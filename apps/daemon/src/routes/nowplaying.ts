import type { NowPlayingMonitor } from "@daemon/services";
import { NowPlayingError } from "@daemon/services";
import type { NowPlayingState } from "@shared";
import { Hono } from "hono";
import { validateNowPlayingCommand } from "./nowplaying-validation";
import { errorResponse, jsonBody } from "./route-helpers";

/** Artwork is served only as one of these image types; anything else is not an image to trust. */
export const ARTWORK_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

/**
 * `/api/nowplaying` — the current track (GET), its artwork bytes (GET), and
 * transport control (POST). State is read + pushed by `NowPlayingMonitor`; the
 * control verb is validated at the edge, then passed through to `media-control`,
 * after which the monitor refreshes so the new play state pushes over SSE.
 */
export function nowPlayingRoutes(monitor: NowPlayingMonitor): Hono {
  return new Hono()
    .get("/", (c) => c.json(monitor.state satisfies NowPlayingState))
    .get("/artwork", (c) => {
      const art = monitor.artwork;
      if (!art) return c.json({ error: "no artwork", code: "not_found" }, 404);
      // The type comes from the media app's metadata: allow-list it, never echo it.
      const type = art.contentType.split(";")[0].trim().toLowerCase();
      if (!ARTWORK_TYPES.has(type)) {
        return c.json({ error: "no artwork", code: "not_found" }, 404);
      }
      return new Response(art.data, {
        headers: {
          "content-type": type,
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; sandbox",
          // Cache-busted by the `?v=<hash>` the track carries, so cache hard.
          "cache-control": "public, max-age=3600",
        },
      });
    })
    .post("/control", async (c) => {
      try {
        const command = validateNowPlayingCommand(await jsonBody(c));
        await monitor.control(command);
        return c.json({ ok: true });
      } catch (err) {
        if (err instanceof NowPlayingError) {
          return c.json({ error: err.message, code: "control_failed" }, 400);
        }
        return errorResponse(c, err);
      }
    });
}
