import { WIDGET_RUNTIME_PATH } from "@shared";
import type { Context, MiddlewareHandler } from "hono";

/** The Vite dev server origin: the only cross-origin caller the daemon allows. */
export const DEV_WEB_ORIGIN = "http://localhost:37293";

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
/** `localhost`, `127.0.0.1` or `[::1]`, with an optional port. Nothing else (no userinfo, no path). */
const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;

/** The Vite dev origin is a caller only outside production. Read per request so tests can flip it. */
function isDevOrigin(origin: string): boolean {
  return origin === DEV_WEB_ORIGIN && process.env.NODE_ENV !== "production";
}

function refuse(c: Context, status: 403 | 415, error: string, code: string): Response {
  return c.json({ error, code }, status);
}

/**
 * The `Host` the client asked for, lower-cased. Browsers always send `Host`; the
 * request URL (built by the server from the same header) covers callers that omit it,
 * such as `app.request` in tests. A missing header cannot come from a browser.
 */
function requestHost(c: Context): string {
  const header = c.req.header("host");
  if (header !== undefined) return header.toLowerCase();
  try {
    return new URL(c.req.url).host.toLowerCase();
  } catch {
    return "";
  }
}

/** True when the request carries a body: a length above 0, or chunked transfer, or a type. */
function hasBody(c: Context): boolean {
  const length = c.req.header("content-length");
  if (length !== undefined && length.trim() !== "0") return true;
  return (
    c.req.header("transfer-encoding") !== undefined || c.req.header("content-type") !== undefined
  );
}

function isApiPath(path: string): boolean {
  return path === "/api" || path.startsWith("/api/");
}

/** Widget frames (`/widgets/<id>/frame`) hold user code. Served only to the dashboard's own page. */
function isWidgetPath(path: string): boolean {
  return path.startsWith("/widgets/");
}

/**
 * The shared frame runtime, `GET /widgets/runtime.js`. It holds no user data. A sandboxed frame
 * has an opaque origin, so its script load arrives as cross-site: this one exact path (read-only
 * methods, no other path under `/widgets/`) skips the fetch-metadata rule. The Host rule still
 * applies.
 */
function isRuntimeRead(c: Context): boolean {
  return c.req.path === WIDGET_RUNTIME_PATH && (c.req.method === "GET" || c.req.method === "HEAD");
}

function isJson(contentType: string | undefined): boolean {
  if (contentType === undefined) return false;
  return contentType.split(";")[0]?.trim().toLowerCase() === "application/json";
}

/**
 * The daemon's single request guard. The daemon is the
 * trust boundary and CORS does not stop a website from sending a write, so every
 * request must pass 4 rules, in order (the `Sec-Fetch-Site` rule runs after the Host rule):
 *
 * 1. `Host` is loopback (any method, any path, SPA documents included). A DNS-rebinding page on `http://evil.tld:<port>`
 *    sends a matching `Origin` and `Host`, so a same-origin check alone passes it. Only
 *    the `Host` allow-list stops it, for reads as well as writes.
 * 2. On a write, an `Origin` header (when present) is `http://<Host>` or the dev web
 *    origin. Another localhost port, a look-alike and `null` are refused. No `Origin`
 *    (curl, scripts) passes.
 * 3. A write that has a body must send `application/json`. `text/plain` is a CORS
 *    "simple" type, so a cross-site page could post it with no preflight.
 *
 * 4. `Sec-Fetch-Site: cross-site` is refused (`cross_site`). `same-site` is refused in
 *    production and allowed in dev (the Vite dev server). `same-origin`, `none` and no header pass.
 *
 * Rules 2 to 4 apply to `/api/*` only: a cross-site `GET /` loads the dashboard. The widget
 * frames (`/widgets/*`) are user code, not the page, so rule 4 applies to them as well. The one
 * exception is the shared runtime script (`GET /widgets/runtime.js`), which has no user data.
 *
 * No mutating route takes a non-JSON body, so there is no per-route exception.
 */
export function requestGuard(): MiddlewareHandler {
  return async (c, next) => {
    const host = requestHost(c);
    if (!LOOPBACK_HOST.test(host)) {
      return refuse(c, 403, "request host refused", "bad_host");
    }
    // The guard is mounted on `*`. The browser rules below protect the API only: a
    // cross-site link to the dashboard page must load it (`frame-ancestors` stops framing).
    if (!isApiPath(c.req.path) && !isWidgetPath(c.req.path)) {
      await next();
      return;
    }
    if (isRuntimeRead(c)) {
      await next();
      return;
    }
    const site = c.req.header("sec-fetch-site")?.toLowerCase();
    if (site === "cross-site") {
      return refuse(c, 403, "cross-site request refused", "cross_site");
    }
    // Another localhost port is same-site. Only the Vite dev server may be one, and only in dev.
    if (site === "same-site" && process.env.NODE_ENV === "production") {
      return refuse(c, 403, "same-site request refused", "cross_site");
    }
    if (WRITE_METHODS.has(c.req.method)) {
      const origin = c.req.header("origin");
      if (origin !== undefined && origin !== `http://${host}` && !isDevOrigin(origin)) {
        return refuse(c, 403, "cross-origin request refused", "cross_origin");
      }
      if (hasBody(c) && !isJson(c.req.header("content-type"))) {
        return refuse(c, 415, "request body must be application/json", "unsupported_media_type");
      }
    }
    await next();
  };
}
