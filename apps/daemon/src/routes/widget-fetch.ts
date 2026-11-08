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

/** Test seams. The route is mounted with the lookup alone in production. */
export interface WidgetFetchDeps {
  fetchImpl?: typeof fetch;
  resolveHost?: HostResolver;
  timeoutMs?: number;
  maxBytes?: number;
}

const defaultResolver: HostResolver = async (host) =>
  (await dnsLookup(host, { all: true })).map((a) => a.address);

type ErrorStatus = 400 | 403 | 404 | 405 | 413 | 502;

function fail(c: Context, status: ErrorStatus, code: WidgetFetchErrorCode | string, error: string) {
  return c.json({ error, code }, status);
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

  return new Hono()
    .get("/:id/fetch", async (c) => {
      const widget = lookup.get(c.req.param("id"));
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

      const resolveHost = memoResolver(baseResolver);
      const host = target.hostname.replace(/^\[|\]$/g, "");
      let addresses: string[];
      try {
        addresses = isIP(host) ? [host] : await resolveHost(host);
      } catch {
        return fail(c, 502, "upstream_failed", "the host did not resolve");
      }
      if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a))) {
        return fail(c, 403, "host_not_allowed", "the host is not a public address");
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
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
          return fail(c, 502, "upstream_failed", "the server answered with a redirect");
        }
        const contentType = replyContentType(res.headers.get("content-type"));
        if (!contentType) {
          await res.body?.cancel();
          return fail(c, 502, "upstream_failed", "the server did not answer with JSON or text");
        }
        const declared = Number(res.headers.get("content-length") ?? 0);
        if (declared > maxBytes) {
          await res.body?.cancel();
          return fail(c, 413, "too_large", `the answer is larger than ${maxBytes} bytes`);
        }
        const { bytes, truncated } = await readBodyCapped(res, maxBytes);
        if (truncated) {
          return fail(c, 413, "too_large", `the answer is larger than ${maxBytes} bytes`);
        }
        // A status that forbids a body (204, 205) must not carry one.
        return new Response(res.status === 204 || res.status === 205 ? null : bytes, {
          status: res.status,
          headers: {
            "content-type": contentType,
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
            "content-security-policy": "default-src 'none'; sandbox",
          },
        });
      } catch {
        const why = controller.signal.aborted ? "the server took too long" : "the request failed";
        return fail(c, 502, "upstream_failed", why);
      } finally {
        clearTimeout(timer);
      }
    })
    .all("/:id/fetch", (c) => {
      c.header("allow", "GET");
      return fail(c, 405, "method_not_allowed", "only GET is allowed");
    });
}
