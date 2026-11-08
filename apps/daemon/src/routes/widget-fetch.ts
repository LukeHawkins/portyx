import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import {
  boundedFetch,
  type HostResolver,
  isPrivateAddress,
  readBodyCapped,
} from "@daemon/services/bounded-fetch";
import type { WidgetLookup } from "@daemon/services/widget-lookup";
import { WIDGET_FETCH_MAX_BYTES, type WidgetFetchErrorCode } from "@shared";
import { type Context, Hono } from "hono";

/** The proxy gives an outside server this long, for the headers and the body together. */
export const WIDGET_FETCH_TIMEOUT_MS = 10_000;

/** Longest `url` query value the proxy accepts. */
const URL_MAX_LENGTH = 2048;

/** A widget may start this many upstream calls at once, then one more every REFILL ms. */
export const WIDGET_FETCH_BURST = 4;
export const WIDGET_FETCH_REFILL_MS = 5000;

/** The proxy runs at most this many upstream calls at once, for all widgets together. */
export const WIDGET_FETCH_CONCURRENCY = 8;

/** At the concurrency cap, a call waits this long (ms) for a free slot, then gets a 429. */
export const WIDGET_FETCH_SLOT_WAIT_MS = 5000;

/** A reply is kept this long (ms), or as long as the upstream `max-age` says if that is longer. */
export const WIDGET_FETCH_CACHE_MS = 10_000;
/** The longest an upstream `max-age` keeps a reply (ms). */
const CACHE_MAX_MS = 10 * 60_000;
/** The replies kept together are at most this many bytes. */
export const WIDGET_FETCH_CACHE_BYTES = 4 * 1024 * 1024;

/** Test seams. The route is mounted with the lookup alone in production. */
export interface WidgetFetchDeps {
  fetchImpl?: typeof fetch;
  resolveHost?: HostResolver;
  timeoutMs?: number;
  maxBytes?: number;
  /** The clock in ms. Default `Date.now`. */
  now?: () => number;
  concurrency?: number;
  /** How long a call waits for a free slot at the concurrency cap (ms). Default 5000. */
  slotWaitMs?: number;
  cacheBytes?: number;
}

const defaultResolver: HostResolver = async (host) =>
  (await dnsLookup(host, { all: true })).map((a) => a.address);

type ErrorStatus = 400 | 403 | 404 | 405 | 413 | 429 | 502;

function fail(
  c: Context,
  status: ErrorStatus,
  code: WidgetFetchErrorCode | string,
  error: string,
  headers?: Record<string, string>,
) {
  return c.json({ error, code }, status, headers);
}

/** What one upstream call gives: a reply to send, or an error to send. */
type Upstream =
  | {
      ok: true;
      status: number;
      contentType: string;
      bytes: Uint8Array;
      keepMs: number;
      /** The upstream `retry-after` of a 429, passed on to the widget. */
      retryAfter: string | null;
    }
  | { ok: false; status: ErrorStatus; code: WidgetFetchErrorCode; error: string };

/** The `max-age` of a `cache-control` header in ms, or 0. */
function maxAgeMs(header: string | null): number {
  const seconds = Number(/(?:^|[\s,])max-age=(\d{1,9})(?:[\s,]|$)/i.exec(header ?? "")?.[1] ?? 0);
  return Math.min(seconds * 1000, CACHE_MAX_MS);
}

/** The `retry-after` value of an upstream reply when it is plain (seconds or a date), else null. */
function retryAfterOf(header: string | null): string | null {
  const text = header?.trim() ?? "";
  return text.length > 0 && text.length <= 64 && /^[\w ,:+-]+$/.test(text) ? text : null;
}

/** Parse the `url` query value into an https URL with no credentials and no custom port. */
function parseTarget(raw: string | undefined): URL | null {
  if (!raw || raw.length > URL_MAX_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "") return null;
  // `new URL` drops the default port 443, so any port left is a custom one.
  if (url.port !== "") return null;
  if (url.hostname === "") return null;
  return url;
}

/** The reply content type for an upstream type, or null when it is neither JSON nor text. */
function replyContentType(upstream: string | null): string | null {
  if (!upstream) return null;
  const [rawType = "", ...params] = upstream.split(";");
  const type = rawType.trim().toLowerCase();
  if (type === "application/json" || /^application\/[\w.+-]+\+json$/.test(type)) {
    return "application/json; charset=utf-8";
  }
  if (type.startsWith("text/")) {
    // Every text type goes back as text/plain, so the browser never renders it as a page.
    const charset = params
      .map((p) => p.trim().match(/^charset=("?)([\w.-]+)\1$/i)?.[2])
      .find((v) => v !== undefined);
    return `text/plain; charset=${charset ?? "utf-8"}`;
  }
  return null;
}

/** Wrap a resolver so one request resolves each host once, and the pre-check matches the fetch. */
function memoResolver(base: HostResolver): HostResolver {
  const seen = new Map<string, Promise<string[]>>();
  return (host) => {
    let answer = seen.get(host);
    if (!answer) {
      answer = base(host);
      seen.set(host, answer);
    }
    return answer;
  };
}

/**
 * `GET /api/widgets/:id/fetch?url=<https url>`: the outside-data proxy for widgets. The daemon
 * reads the URL for the widget only when its host is in the manifest `hosts` (exact match).
 * The URL must be https with no credentials and no custom port. Every address the host resolves
 * to must be public; redirects stay on the same origin and are checked the same way. The call is
 * GET only and forwards no cookies or auth headers. The reply is capped, has a timeout, and
 * only JSON or text goes back, with the upstream status. Mounted at `/api/widgets`, so the
 * request guard (loopback Host, same-origin) covers it like every other `/api` route.
 */
export function widgetFetchRoutes(lookup: WidgetLookup, deps: WidgetFetchDeps = {}) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const baseResolver = deps.resolveHost ?? defaultResolver;
  const timeoutMs = deps.timeoutMs ?? WIDGET_FETCH_TIMEOUT_MS;
  const maxBytes = deps.maxBytes ?? WIDGET_FETCH_MAX_BYTES;
  const now = deps.now ?? Date.now;
  const concurrency = deps.concurrency ?? WIDGET_FETCH_CONCURRENCY;
  const cacheBytes = deps.cacheBytes ?? WIDGET_FETCH_CACHE_BYTES;
  const slotWaitMs = deps.slotWaitMs ?? WIDGET_FETCH_SLOT_WAIT_MS;

  // One upstream call per URL at a time: a second request for the same URL waits for the first.
  const inflight = new Map<string, Promise<Upstream>>();
  // A short cache by URL, oldest first (Map order), capped by the bytes it holds.
  const replies = new Map<string, { until: number; reply: Upstream & { ok: true } }>();
  let cachedBytes = 0;
  let running = 0;
  // Calls that wait for a free slot, first come first served.
  const waiting: Array<(got: boolean) => void> = [];

  /** Take a slot. At the cap, wait up to `slotWaitMs` for one. False when none came free. */
  const takeSlot = (): Promise<boolean> => {
    if (running < concurrency) {
      running++;
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        const at = waiting.indexOf(waiter);
        if (at >= 0) waiting.splice(at, 1);
        resolve(false);
      }, slotWaitMs);
      timer.unref?.();
      const waiter = (got: boolean) => {
        clearTimeout(timer);
        resolve(got);
      };
      waiting.push(waiter);
    });
  };
  /** Give a slot back: the first waiting call takes it over, else it is free. */
  const freeSlot = () => {
    const next = waiting.shift();
    if (next) next(true);
    else running--;
  };
  // A token bucket per widget. Only a call that would reach the upstream takes a token.
  const buckets = new Map<string, { tokens: number; at: number }>();

  const dropReply = (url: string) => {
    const entry = replies.get(url);
    if (!entry) return;
    cachedBytes -= entry.reply.bytes.byteLength;
    replies.delete(url);
  };
  const cachedReply = (url: string) => {
    const entry = replies.get(url);
    if (!entry) return null;
    if (entry.until <= now()) {
      dropReply(url);
      return null;
    }
    return entry.reply;
  };
  const keepReply = (url: string, reply: Upstream & { ok: true }) => {
    if (reply.bytes.byteLength > cacheBytes) return;
    dropReply(url);
    replies.set(url, { until: now() + reply.keepMs, reply });
    cachedBytes += reply.bytes.byteLength;
    for (const oldest of replies.keys()) {
      if (cachedBytes <= cacheBytes) break;
      dropReply(oldest);
    }
  };

  /** Take one token from the bucket of the widget. Returns the wait in ms when it is empty, else 0. */
  const takeToken = (id: string): number => {
    const t = now();
    const bucket = buckets.get(id) ?? { tokens: WIDGET_FETCH_BURST, at: t };
    bucket.tokens = Math.min(
      WIDGET_FETCH_BURST,
      bucket.tokens + (t - bucket.at) / WIDGET_FETCH_REFILL_MS,
    );
    bucket.at = t;
    buckets.set(id, bucket);
    if (bucket.tokens < 1) return Math.ceil((1 - bucket.tokens) * WIDGET_FETCH_REFILL_MS);
    bucket.tokens -= 1;
    return 0;
  };

  /** The one upstream call: resolve the host, check the addresses, fetch, read a capped body. */
  const callUpstream = async (target: URL): Promise<Upstream> => {
    const failure = (status: ErrorStatus, code: WidgetFetchErrorCode, error: string): Upstream => ({
      ok: false,
      status,
      code,
      error,
    });
    // The timer starts before the DNS lookup, so a slow lookup counts against the same limit.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resolveHost = memoResolver(baseResolver);
      const host = target.hostname.replace(/^\[|\]$/g, "");
      let addresses: string[];
      try {
        addresses = isIP(host)
          ? [host]
          : await Promise.race([
              resolveHost(host),
              new Promise<never>((_, reject) => {
                controller.signal.addEventListener("abort", () => reject(new Error("timeout")), {
                  once: true,
                });
              }),
            ]);
      } catch {
        return controller.signal.aborted
          ? failure(502, "upstream_failed", "the server took too long")
          : failure(502, "upstream_failed", "the host did not resolve");
      }
      if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a))) {
        return failure(403, "host_not_allowed", "the host is not a public address");
      }
      const res = await boundedFetch(
        fetchImpl,
        target.href,
        {
          method: "GET",
          headers: { accept: "application/json, text/plain;q=0.9", "user-agent": "portyx" },
          signal: controller.signal,
        },
        { sameOriginOnly: true, trustedOrigin: "", resolveHost },
      );
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel();
        return failure(502, "upstream_failed", "the server answered with a redirect");
      }
      const contentType = replyContentType(res.headers.get("content-type"));
      if (!contentType) {
        await res.body?.cancel();
        return failure(502, "upstream_failed", "the server did not answer with JSON or text");
      }
      const declared = Number(res.headers.get("content-length") ?? 0);
      if (declared > maxBytes) {
        await res.body?.cancel();
        return failure(413, "too_large", `the answer is larger than ${maxBytes} bytes`);
      }
      const { bytes, truncated } = await readBodyCapped(res, maxBytes);
      if (truncated)
        return failure(413, "too_large", `the answer is larger than ${maxBytes} bytes`);
      const fresh = res.status >= 200 && res.status < 300;
      const keepMs = Math.max(
        WIDGET_FETCH_CACHE_MS,
        fresh ? maxAgeMs(res.headers.get("cache-control")) : 0,
      );
      // A status that forbids a body (204, 205) must not carry one.
      const body = res.status === 204 || res.status === 205 ? new Uint8Array(0) : bytes;
      const retryAfter = res.status === 429 ? retryAfterOf(res.headers.get("retry-after")) : null;
      return { ok: true, status: res.status, contentType, bytes: body, keepMs, retryAfter };
    } catch {
      return controller.signal.aborted
        ? failure(502, "upstream_failed", "the server took too long")
        : failure(502, "upstream_failed", "the request failed");
    } finally {
      clearTimeout(timer);
    }
  };

  const send = (c: Context, up: Upstream) => {
    if (!up.ok) return fail(c, up.status, up.code, up.error);
    return new Response(up.status === 204 || up.status === 205 ? null : up.bytes, {
      status: up.status,
      headers: {
        "content-type": up.contentType,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        ...(up.retryAfter ? { "retry-after": up.retryAfter } : {}),
      },
    });
  };

  return new Hono()
    .get("/:id/fetch", async (c) => {
      const id = c.req.param("id");
      const widget = lookup.get(id);
      if (!widget) return fail(c, 404, "unknown_widget", "no widget with this id");
      if (!widget.enabled) return fail(c, 403, "widget_disabled", "this widget is switched off");

      const target = parseTarget(c.req.query("url"));
      if (!target) {
        return fail(c, 400, "bad_url", "url must be a https URL with no login and no port");
      }
      const hosts = (widget.manifest?.hosts ?? []).map((h) => h.toLowerCase());
      if (!hosts.includes(target.hostname)) {
        return fail(
          c,
          403,
          "host_not_allowed",
          `host ${target.hostname} is not in the widget hosts`,
        );
      }

      const key = target.href;
      const hit = cachedReply(key);
      if (hit) return send(c, hit);
      const shared = inflight.get(key);
      if (shared) return send(c, await shared);

      // At the cap, wait for a free slot: a page with many widgets must not fail at load.
      if (!(await takeSlot())) {
        return fail(c, 429, "rate_limited", "too many outside requests are running, try again", {
          "retry-after": "1",
        });
      }
      try {
        // The same URL may have been fetched, or may be running, while this call waited.
        const late = cachedReply(key);
        if (late) return send(c, late);
        const same = inflight.get(key);
        if (same) return send(c, await same);
        const waitMs = takeToken(id);
        if (waitMs > 0) {
          return fail(
            c,
            429,
            "rate_limited",
            "this widget reads outside data too often, read less often or in one call",
            { "retry-after": String(Math.ceil(waitMs / 1000)) },
          );
        }
        const call = callUpstream(target).then((up) => {
          if (up.ok) keepReply(key, up);
          return up;
        });
        inflight.set(key, call);
        try {
          return send(c, await call);
        } finally {
          inflight.delete(key);
        }
      } finally {
        freeSlot();
      }
    })
    .all("/:id/fetch", (c) => {
      c.header("allow", "GET");
      return fail(c, 405, "method_not_allowed", "only GET is allowed");
    });
}
