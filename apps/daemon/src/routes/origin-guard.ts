import type { Context } from "hono";

/** The Vite dev server origin: the only cross-origin caller the daemon allows. */
export const DEV_WEB_ORIGIN = "http://localhost:37293";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * True when the request carries an `Origin` header that is not a loopback page.
 * Browsers always send `Origin` on a cross-site POST, and a page on any website can
 * POST to `http://127.0.0.1:<port>` (CORS only stops it reading the reply, not the
 * write). A missing `Origin` (curl, scripts, same-origin GET) is allowed: only a
 * browser page is the threat. The literal `null` origin (sandboxed iframe, file:)
 * is rejected.
 */
export function isForeignOrigin(origin: string | undefined): boolean {
  if (origin === undefined) return false;
  try {
    return !LOOPBACK_HOSTS.has(new URL(origin).hostname);
  } catch {
    return true;
  }
}

/** A 403 response when the request came from a non-loopback origin, else null. */
export function rejectForeignOrigin(c: Context): Response | null {
  if (!isForeignOrigin(c.req.header("origin"))) return null;
  return c.json({ error: "cross-origin request refused", code: "forbidden_origin" }, 403);
}

/**
 * Same-origin check for state-changing, sensitive requests. CORS does not stop
 * a cross-site POST from being sent, so the daemon refuses it here. A missing
 * `Origin` header passes (curl, same-origin GET-like tools); a present one must
 * be the dev web origin or equal to the origin of the request itself.
 */
export function isAllowedOrigin(origin: string | undefined, requestUrl: string): boolean {
  if (origin === undefined) return true;
  if (origin === DEV_WEB_ORIGIN) return true;
  try {
    return origin === new URL(requestUrl).origin;
  } catch {
    return false;
  }
}

/** Returns a 403 response for a cross-origin request, or null when it may proceed. */
export function rejectCrossOrigin(c: Context): Response | null {
  if (isAllowedOrigin(c.req.header("origin"), c.req.url)) return null;
  return c.json({ error: "cross-origin request refused", code: "forbidden_origin" }, 403);
}
