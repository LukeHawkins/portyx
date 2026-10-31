import type { Context } from "hono";

/** The Vite dev server origin: the only cross-origin caller the daemon allows. */
export const DEV_WEB_ORIGIN = "http://localhost:37293";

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
