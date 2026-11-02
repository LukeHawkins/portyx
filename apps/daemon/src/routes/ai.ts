import {
  AI_TOKEN_MAX,
  AI_TOKEN_PATTERN,
  type AiTokenStore,
  type ConfigStore,
} from "@daemon/services";
import { AI_PROXY_PREFIX, type AiStatus } from "@shared";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { ValidationError } from "./config-validation";
import { disableIdleTimeout } from "./idle-timeout";
import { errorResponse, jsonBody } from "./route-helpers";

/** Request body limit for the proxy: 1 MB. */
export const AI_BODY_LIMIT = 1024 * 1024;

/** The gateway used when `settings.gateway.baseUrl` is empty (DEVOPS.md "LLM gateway"). */
const DEFAULT_GATEWAY = "http://127.0.0.1:8787";

/** Only these paths (under `${AI_PROXY_PREFIX}`) are forwarded, each with one method. */
const ALLOWED: Record<string, string> = { "chat/completions": "POST" };

/** The only request headers forwarded upstream. Everything else is dropped. */
const FORWARD_REQUEST = new Set(["accept", "content-type"]);
/** The only upstream content types passed back: the proxy returns JSON or an event stream. */
const PASS_TYPES = new Set(["application/json", "text/event-stream"]);
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const STRIP_RESPONSE = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
  "content-encoding",
  "set-cookie",
]);

function upstreamBase(raw: string): URL | null {
  try {
    const url = new URL(raw === "" ? DEFAULT_GATEWAY : raw);
    if (url.protocol === "https:") return url;
    // Plain http carries the bearer token in the clear: loopback only.
    return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

/** `GET /api/ai/status`, `PUT /api/ai/token`, and the `POST /api/ai/v1/*` proxy. */
export function aiRoutes(
  store: ConfigStore,
  tokens: AiTokenStore,
  fetchImpl: typeof fetch = fetch,
): Hono {
  const app = new Hono();

  app.get("/status", async (c) => {
    const token = await tokens.get();
    const { settings } = await store.read();
    const body: AiStatus = {
      available: token !== null,
      tokenSet: token !== null,
      baseUrl: settings.gateway.baseUrl,
    };
    return c.json(body);
  });

  app.put("/token", async (c) => {
    try {
      const body = await jsonBody(c);
      const token =
        typeof body === "object" && body !== null && "token" in body
          ? (body as { token: unknown }).token
          : undefined;
      if (token === null) {
        await tokens.clear();
        return c.body(null, 204);
      }
      if (
        typeof token !== "string" ||
        token.length > AI_TOKEN_MAX ||
        !AI_TOKEN_PATTERN.test(token.trim())
      ) {
        throw new ValidationError(
          `token must be 1 to ${AI_TOKEN_MAX} printable ASCII characters with no spaces, or null`,
        );
      }
      await tokens.set(token.trim());
      return c.body(null, 204);
    } catch (err) {
      return errorResponse(c, err);
    }
  });

  app.use(
    "/v1/*",
    bodyLimit({
      maxSize: AI_BODY_LIMIT,
      onError: (c) => c.json({ error: "request body too large", code: "payload_too_large" }, 413),
    }),
  );

  app.all("/v1/*", async (c) => {
    const rest = c.req.path.slice(`${AI_PROXY_PREFIX}/`.length);
    const method = ALLOWED[rest];
    if (method === undefined) {
      return c.json({ error: "AI path not found", code: "not_found" }, 404);
    }
    if (c.req.method !== method) {
      return c.json({ error: "method not allowed", code: "method_not_allowed" }, 405);
    }
    const token = await tokens.get();
    if (token === null) {
      return c.json({ error: "no AI token is set", code: "ai_unavailable" }, 503);
    }
    const payload = new Uint8Array(await c.req.arrayBuffer());
    if (payload.byteLength > AI_BODY_LIMIT) {
      return c.json({ error: "request body too large", code: "payload_too_large" }, 413);
    }

    const base = upstreamBase((await store.read()).settings.gateway.baseUrl);
    if (base === null) {
      return c.json({ error: "the gateway base URL is not valid", code: "ai_upstream" }, 502);
    }
    const target = `${base.origin}${base.pathname.replace(/\/+$/, "")}/v1/${rest}`;

    // A reply can stream for minutes: Bun's 10 s idle timeout would drop it.
    disableIdleTimeout(c.env, c.req.raw);

    // Abort the upstream call when the client goes away (Stop in the UI).
    const controller = new AbortController();
    const signal = c.req.raw.signal;
    const onAbort = () => controller.abort();
    signal.addEventListener("abort", onAbort);
    const done = () => signal.removeEventListener("abort", onAbort);

    let upstream: Response;
    try {
      const headers = new Headers();
      for (const [name, value] of c.req.raw.headers) {
        if (FORWARD_REQUEST.has(name.toLowerCase())) headers.set(name, value);
      }
      headers.set("authorization", `Bearer ${token}`);
      // keepalive false: a fresh connection per prompt, so a stale pooled connection can
      // never make the runtime resend the POST (a prompt would run twice).
      upstream = await fetchImpl(target, {
        method,
        headers,
        body: payload,
        redirect: "manual",
        keepalive: false,
        signal: controller.signal,
      });
    } catch {
      done();
      return c.json({ error: "the AI gateway could not be reached", code: "ai_upstream" }, 502);
    }

    const type = upstream.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (upstream.status >= 300 && upstream.status < 400) {
      done();
      void upstream.body?.cancel().catch(() => {});
      return c.json({ error: "the AI gateway sent a redirect", code: "ai_upstream" }, 502);
    }
    if (!PASS_TYPES.has(type)) {
      done();
      void upstream.body?.cancel().catch(() => {});
      return c.json({ error: "the AI gateway sent an unexpected reply", code: "ai_upstream" }, 502);
    }

    const out = new Headers();
    for (const [name, value] of upstream.headers) {
      if (!STRIP_RESPONSE.has(name.toLowerCase())) out.set(name, value);
    }
    out.set("cache-control", "no-store");
    out.set("x-accel-buffering", "no");
    out.set("x-content-type-options", "nosniff");
    out.set("content-security-policy", "default-src 'none'; sandbox");

    // Drop the abort listener when the body ends or the client cancels.
    let body: ReadableStream<Uint8Array> | null = null;
    if (upstream.body) {
      const reader = upstream.body.getReader();
      body = new ReadableStream<Uint8Array>({
        async pull(ctl) {
          try {
            const { done: end, value } = await reader.read();
            if (end) {
              done();
              ctl.close();
            } else {
              ctl.enqueue(value);
            }
          } catch (err) {
            done();
            ctl.error(err);
          }
        },
        cancel(reason) {
          done();
          controller.abort();
          return reader.cancel(reason);
        },
      });
    } else {
      done();
    }
    return new Response(body, { status: upstream.status, headers: out });
  });

  return app;
}
