import { mkdir } from "node:fs/promises";
import { OPEN_BIN, type ThemeService } from "@daemon/services";
import { ensureRiceGuides } from "@daemon/services/rice-guides";
import { ThemeIncomingError } from "@daemon/services/theme-service";
import { type Context, Hono } from "hono";
import { realSpawn, type SpawnFn } from "./system";

/** True when an `If-None-Match` header names this ETag (or `*`, or a weak copy of it). */
function matches(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header
    .split(",")
    .map((part) => part.trim().replace(/^W\//, ""))
    .some((part) => part === "*" || part === etag);
}

/** The error answer for accept and discard. Every body follows `{ error, code }`. */
function incomingFailure(c: Context, err: unknown, failCode: string, failText: string): Response {
  if (err instanceof ThemeIncomingError) {
    if (err.code === "no_incoming") {
      return c.json({ error: "no incoming theme", code: "no_incoming_theme" }, 404);
    }
    const texts = {
      theme_is_link: "theme.css is a link, so it is not replaced",
      theme_not_file: "theme.css is not a regular file",
      incoming_is_link: "theme.incoming.css is a link, so it is not used: discard it",
      replaced_unusable: ".replaced is a link or not a folder, so the old theme cannot be kept",
    } as const;
    const text = texts[err.code];
    return c.json({ error: text, code: err.code }, 409);
  }
  return c.json({ error: failText, code: failCode }, 500);
}

/**
 * `/api/theme` and `/api/theme.css`: the user's theme file. Only the one file in the rice
 * folder is served; there is no path parameter, so nothing else on disk can be reached.
 * `POST /api/theme/reveal` creates the folder if it is missing, writes the AI guides into it
 * (`ensureRiceGuides`) and opens it in Finder. `POST /api/theme/incoming/accept` makes the held
 * theme from an import or restore the theme; `POST /api/theme/incoming/discard` deletes it.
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
    .post("/theme/incoming/accept", async (c) => {
      try {
        return c.json(await theme.acceptIncoming());
      } catch (err) {
        return incomingFailure(c, err, "theme_accept_failed", "could not use the incoming theme");
      }
    })
    .post("/theme/incoming/discard", async (c) => {
      try {
        return c.json(await theme.discardIncoming());
      } catch (err) {
        return incomingFailure(
          c,
          err,
          "theme_discard_failed",
          "could not discard the incoming theme",
        );
      }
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
