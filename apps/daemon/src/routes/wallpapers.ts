import type { WallpaperStore } from "@daemon/services";
import type { WallpaperListResponse } from "@shared";
import { Hono } from "hono";

/**
 * `/api/wallpapers` — list available wallpapers (GET `/`) and serve a downscaled,
 * cached copy by name (GET `/:name`). The name is untrusted; the store validates
 * it against path traversal before touching the filesystem.
 */
export function wallpaperRoutes(store: WallpaperStore): Hono {
  return new Hono()
    .get("/", async (c) => {
      return c.json((await store.listing()) satisfies WallpaperListResponse);
    })
    .get("/:name", async (c) => {
      const optimised = await store.optimised(c.req.param("name"));
      if (!optimised) {
        return c.json({ error: "wallpaper not found", code: "not_found" }, 404);
      }
      // The URL holds only the filename, and the folder can change, so the browser
      // must revalidate. The ETag is built from the source's real path, mtime and size.
      const headers = {
        "cache-control": "no-cache",
        etag: optimised.etag,
      };
      const sent = (c.req.header("if-none-match") ?? "")
        .split(",")
        .map((t) => t.trim().replace(/^W\//, ""));
      if (sent.includes(optimised.etag) || sent.includes("*")) {
        return new Response(null, { status: 304, headers });
      }
      return new Response(Bun.file(optimised.path), {
        headers: { ...headers, "content-type": optimised.contentType },
      });
    });
}
