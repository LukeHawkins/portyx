import type { WidgetStore } from "@daemon/services";
import { WIDGET_ID_PATTERN } from "@shared";
import { Hono } from "hono";

const MODULE_FILE = /^(.+)\.js$/;

/** `GET /api/widgets`: the user's widgets (the same payload as the `widgets` SSE event). Mounted at `/api/widgets`. */
export function widgetRoutes(store: WidgetStore): Hono {
  return new Hono().get("/", async (c) => c.json(await store.response()));
}

/**
 * `GET /widgets/<id>.js?v=<hash>`: the compiled module of one widget, for the dashboard to import
 * (same origin, so the CSP `script-src 'self'` allows it). Only a valid id is looked up, so no
 * path reaches the disk. The `v` of the current module gets a one-year immutable cache; any
 * other `v` (or none) gets the current module with `no-cache`. An unknown widget, or one that
 * did not compile, is a 404. Mounted at `/widgets`, before the SPA catch-all.
 */
export function widgetModuleRoutes(store: WidgetStore): Hono {
  const notFound = (c: { json: (body: unknown, status: 404) => Response }) =>
    c.json({ error: "widget module not found", code: "not_found" }, 404);
  return new Hono()
    .get("/:file", async (c) => {
      const id = MODULE_FILE.exec(c.req.param("file"))?.[1];
      if (id === undefined || !WIDGET_ID_PATTERN.test(id)) return notFound(c);
      const found = await store.module(id);
      if (!found) return notFound(c);
      const current = c.req.query("v") === found.hash;
      return new Response(found.js, {
        status: 200,
        headers: {
          "content-type": "text/javascript; charset=utf-8",
          "cache-control": current ? "public, max-age=31536000, immutable" : "no-cache",
          "x-content-type-options": "nosniff",
        },
      });
    })
    .all("*", (c) => notFound(c));
}
