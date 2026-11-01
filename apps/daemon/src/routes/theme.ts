import type { ThemeService } from "@daemon/services";
import { Hono } from "hono";

/** True when an `If-None-Match` header names this ETag (or `*`, or a weak copy of it). */
function matches(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header
    .split(",")
    .map((part) => part.trim().replace(/^W\//, ""))
    .some((part) => part === "*" || part === etag);
}

/**
 * `/api/theme` and `/api/theme.css`: the user's theme file. Only the one file in the rice
 * folder is served; there is no path parameter, so nothing else on disk can be reached.
 * Mounted at `/api`.
 */
export function themeRoutes(theme: ThemeService): Hono {
  return new Hono()
    .get("/theme", async (c) => c.json(await theme.state()))
    .get("/theme.css", async (c) => {
      const { css, state } = await theme.css();
      const headers: Record<string, string> = {
        "content-type": "text/css; charset=utf-8",
        "cache-control": "no-cache",
        "x-content-type-options": "nosniff",
      };
      if (state.version !== null) {
        const etag = `"${state.version}"`;
        headers.etag = etag;
        if (matches(c.req.header("if-none-match"), etag)) {
          return new Response(null, { status: 304, headers });
        }
      }
      return new Response(css, { status: 200, headers });
    });
}
