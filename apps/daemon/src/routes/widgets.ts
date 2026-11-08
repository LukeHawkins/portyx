import {
  frameVersion,
  type RuntimeLoader,
  renderWidgetFrame,
  type WidgetStore,
} from "@daemon/services";
import { WIDGET_ID_PATTERN } from "@shared";
import { Hono } from "hono";

const IMMUTABLE = "public, max-age=31536000, immutable";

/** `GET /api/widgets`: the user's widgets (the same payload as the `widgets` SSE event). Mounted at `/api/widgets`. */
export function widgetRoutes(store: WidgetStore): Hono {
  return new Hono().get("/", async (c) => c.json(await store.response()));
}

/** The origin of the request: the scheme of the URL and the `Host` the browser sent (checked by the guard). */
function requestOrigin(url: string, host: string | undefined): string {
  const parsed = new URL(url);
  return `${parsed.protocol}//${host ?? parsed.host}`;
}

/**
 * The sandboxed widget frames. Mounted at `/widgets`, before the SPA catch-all.
 *
 * - `GET /widgets/runtime.js?v=<hash>`: the frame runtime (React-compatible runtime and kit),
 *   one file for every frame. It holds no user data. `Cross-Origin-Resource-Policy:
 *   cross-origin` lets a sandboxed frame (an opaque origin) load it. The `v` of the current
 *   runtime gets a one-year immutable cache; any other `v` gets the current runtime with
 *   `no-cache`. With widgets off (`PORTYX_WIDGETS=off`) it is a 404. The request guard exempts this one path from the cross-site rule.
 * - `GET /widgets/<id>/frame?v=<hash>`: one HTML document per widget, with its own CSP, with
 *   `frame-ancestors 'self'` and `X-Frame-Options: SAMEORIGIN` (the dashboard keeps DENY). The
 *   `v` of the current frame (`frameVersion`: widget, title, runtime, template) gets the
 *   immutable cache; any other `v` gets the current document with `no-store`. An unknown, switched off or failed
 *   widget is a 404. A missing runtime is a 503 with a plain sentence. Only a valid id is looked
 *   up, so no path reaches the disk.
 *
 * No other widget asset is served.
 */
export function widgetFrameRoutes(store: WidgetStore, loadRuntime: RuntimeLoader): Hono {
  const notFound = (c: { json: (body: unknown, status: 404) => Response }) =>
    c.json({ error: "widget not found", code: "not_found" }, 404);
  return new Hono()
    .get("/runtime.js", async (c) => {
      // Widgets off: the runtime is not served either, so a website cannot detect Portyx by it.
      if (store.isOff) return notFound(c);
      const loaded = await loadRuntime();
      if ("error" in loaded) {
        return c.json({ error: loaded.error, code: "runtime_missing" }, 503, {
          "cache-control": "no-store",
        });
      }
      const { runtime } = loaded;
      const current = c.req.query("v") === runtime.version;
      return new Response(runtime.js, {
        status: 200,
        headers: {
          "content-type": "text/javascript; charset=utf-8",
          "cache-control": current ? IMMUTABLE : "no-cache",
          "x-content-type-options": "nosniff",
          "cross-origin-resource-policy": "cross-origin",
        },
      });
    })
    .get("/:id/frame", async (c) => {
      const id = c.req.param("id");
      if (!WIDGET_ID_PATTERN.test(id)) return notFound(c);
      const found = await store.frame(id);
      if (!found) return notFound(c);
      const loaded = await loadRuntime();
      if ("error" in loaded) {
        return c.json({ error: loaded.error, code: "runtime_missing" }, 503, {
          "cache-control": "no-store",
        });
      }
      const origin = requestOrigin(c.req.url, c.req.header("host"));
      const { html, csp } = renderWidgetFrame(
        { id, title: found.title, js: found.js },
        loaded.runtime,
        origin,
      );
      // A stale `v` (an old widget, title, runtime or template) gets the current document, but the
      // browser must not keep it for a year under that URL.
      const current =
        c.req.query("v") === frameVersion(found.hash, found.title, loaded.runtime.version);
      return new Response(html, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": current ? IMMUTABLE : "no-store",
          "content-security-policy": csp,
          "x-frame-options": "SAMEORIGIN",
          "x-content-type-options": "nosniff",
        },
      });
    })
    .all("*", (c) => notFound(c));
}
