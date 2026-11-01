import { AI_TOKEN_MAX, type AiTokenStore, type ConfigStore } from "@daemon/services";
import { AI_PROXY_PREFIX, type AiStatus } from "@shared";
import { Hono } from "hono";
import { ValidationError } from "./config-validation";
import { errorResponse, jsonBody } from "./route-helpers";

/** Request body limit for the proxy: 1 MB. */
export const AI_BODY_LIMIT = 1024 * 1024;

/** The gateway used when `settings.gateway.baseUrl` is empty (DEVOPS.md "LLM gateway"). */
const DEFAULT_GATEWAY = "http://127.0.0.1:8787";

/** Only these paths (under `${AI_PROXY_PREFIX}`) are forwarded, each with one method. */
const ALLOWED: Record<string, string> = { "chat/completions": "POST" };

/** Hop-by-hop headers plus the ones the daemon sets itself. Never forwarded. */
const STRIP_REQUEST = new Set([
  "authorization",
  "cookie",
  "host",
  "origin",
  "referer",
  "content-length",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);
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
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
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
      if (typeof token !== "string" || token.trim() === "" || token.length > AI_TOKEN_MAX) {
        throw new ValidationError(
          `token must be a non-empty string of ${AI_TOKEN_MAX} characters or fewer, or null`,
        );
      }
      await tokens.set(token.trim());
      return c.body(null, 204);
    } catch (err) {
      return errorResponse(c, err);
    }
  });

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
    const declared = Number(c.req.header("content-length") ?? "0");
    if (declared > AI_BODY_LIMIT) {
      return c.json({ error: "request body too large", code: "payload_too_large" }, 413);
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

    const headers = new Headers();
    for (const [name, value] of c.req.raw.headers) {
      if (!STRIP_REQUEST.has(name.toLowerCase())) headers.set(name, value);
    }
    headers.set("authorization", `Bearer ${token}`);

    // Abort the upstream call when the client goes away (Stop in the UI).
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    c.req.raw.signal.addEventListener("abort", onAbort);

    let upstream: Response;
    try {
      upstream = await fetchImpl(target, {
        method,
        headers,
        body: payload,
        redirect: "manual",
        signal: controller.signal,
      });
    } catch {
      c.req.raw.signal.removeEventListener("abort", onAbort);
      return c.json({ error: "the AI gateway could not be reached", code: "ai_upstream" }, 502);
    }

    const out = new Headers();
    for (const [name, value] of upstream.headers) {
      if (!STRIP_RESPONSE.has(name.toLowerCase())) out.set(name, value);
    }
    out.set("cache-control", "no-store");
    out.set("x-accel-buffering", "no");
    return new Response(upstream.body, { status: upstream.status, headers: out });
  });

  return app;
}
