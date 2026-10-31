import type { Context } from "hono";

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
