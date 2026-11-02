import {
  ICON_SEARCH_DEFAULT_LIMIT,
  ICON_SEARCH_MAX_LIMIT,
  type IconSearchResponse,
  isIconSet,
} from "@shared";
import type { Context } from "hono";
import { Hono } from "hono";
import type { IconCatalog } from "@daemon/services/icon-catalog";

const notFound = { error: "icon not found", code: "not_found" } as const;

/**
 * `/api/icons` — the daemon is the icon authority. `GET /search` feeds the picker;
 * `GET /<set>/<name>.svg` serves one resolved icon. SVG responses are locked down
 * (`nosniff`, a `default-src 'none'; sandbox` CSP) and cached hard, validated by an
 * ETag from the icon-package versions. Names are checked against catalog Maps, so
 * prototype names are plain 404s.
 */
export function iconRoutes(catalog: IconCatalog): Hono {
  return (
    new Hono()
      .get("/search", async (c) => {
        const set = c.req.query("set") ?? "lucide";
        if (!isIconSet(set)) {
          return c.json({ error: "set must be lucide or si", code: "bad_request" }, 400);
        }
        const rawLimit = c.req.query("limit");
        const parsed = rawLimit === undefined ? ICON_SEARCH_DEFAULT_LIMIT : Number(rawLimit);
        const limit = Number.isInteger(parsed)
          ? Math.min(Math.max(parsed, 1), ICON_SEARCH_MAX_LIMIT)
          : ICON_SEARCH_DEFAULT_LIMIT;
        const query = (c.req.query("q") ?? "").slice(0, 64);
        const { total, results } = await catalog.search(set, query, limit);
        return c.json({ set, query, total, results } satisfies IconSearchResponse);
      })
      .get("/v/:version/:set/:file", (c) =>
        serveIcon(c, catalog, c.req.param("set"), c.req.param("file"), c.req.param("version")),
      )
      // Unversioned URL: kept for old clients; revalidates instead of caching forever.
      .get("/:set/:file", (c) =>
        serveIcon(c, catalog, c.req.param("set"), c.req.param("file"), null),
      )
  );
}

async function serveIcon(
  c: Context,
  catalog: IconCatalog,
  set: string,
  file: string,
  version: string | null,
): Promise<Response> {
  if (!isIconSet(set) || !file.endsWith(".svg")) return c.json(notFound, 404);
  const icon = await catalog.resolve(set, file.slice(0, -4));
  if (!icon) return c.json(notFound, 404);
  const etag = `"${catalog.version()}"`;
  // `immutable` only when the URL pins the catalog version this daemon serves.
  const immutable = version !== null && version === catalog.version();
  const headers = {
    "content-type": "image/svg+xml",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    "cache-control": immutable ? "public, max-age=31536000, immutable" : "public, no-cache",
    etag,
  };
  if (c.req.header("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(icon.svg, { headers });
}
