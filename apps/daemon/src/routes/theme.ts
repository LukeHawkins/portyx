import { mkdir } from "node:fs/promises";
import { OPEN_BIN, type ThemeService } from "@daemon/services";
import { ensureRiceGuides } from "@daemon/services/rice-guides";
import { Hono } from "hono";
import { realSpawn, type SpawnFn } from "./system";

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
 * `POST /api/theme/reveal` creates the folder if it is missing, writes the AI guides into it
 * (`ensureRiceGuides`) and opens it in Finder.
 * Mounted at `/api`.
 */
export function themeRoutes(theme: ThemeService, spawn: SpawnFn = realSpawn): Hono {
  return new Hono()
    .get("/theme", async (c) => c.json(await theme.state()))
    .post("/theme/reveal", async (c) => {
      try {
        // Only a missing folder is created. An existing folder keeps its mode and content.
        await mkdir(theme.folder, { recursive: true, mode: 0o700 });
        // The guides (AGENTS.md and more) make the folder useful to an AI. A failure here
        // must not stop the folder from opening.
        await ensureRiceGuides(theme.folder).catch(() => {});
        const result = await spawn([OPEN_BIN, theme.folder]);
        if (result.code !== 0) throw new Error("open failed");
      } catch {
        return c.json({ error: "could not open the theme folder", code: "reveal_failed" }, 500);
      }
      return c.body(null, 204);
    })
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
