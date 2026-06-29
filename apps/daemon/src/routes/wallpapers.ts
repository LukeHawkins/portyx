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
      const wallpapers = await store.list();
      return c.json({ wallpapers } satisfies WallpaperListResponse);
    })
    .get("/:name", async (c) => {
      const optimised = await store.optimised(c.req.param("name"));
      if (!optimised) {
        return c.json({ error: "wallpaper not found", code: "not_found" }, 404);
      }
      return new Response(Bun.file(optimised.path), {
        headers: {
          "content-type": optimised.contentType,
          // Cached copies are content-addressed by source identity; safe to cache hard.
          "cache-control": "public, max-age=86400",
        },
      });
    });
}
