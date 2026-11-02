import {
  type ConfigStore,
  type EventBus,
  LaunchError,
  launchShortcut,
  type ShortcutIcons,
  type ShortcutMonitor,
} from "@daemon/services";
import type { ShortcutsResponse } from "@shared";
import type { Context } from "hono";
import { Hono } from "hono";
import { errorResponse, jsonBody } from "./route-helpers";
import {
  checkPatchTarget,
  validateShortcutCreate,
  validateShortcutOrder,
  validateShortcutPatch,
} from "./shortcut-validation";

/**
 * `/api/shortcuts` — the resolved snapshot (GET) plus shortcut CRUD, a launch
 * action, and favicon serving. Shortcuts persist to the config store; every
 * mutation re-broadcasts the config and refreshes the monitor (which pushes a
 * fresh `shortcuts` snapshot over SSE so all tabs converge), then warms any
 * newly-added URL's title/favicon in the background. Input is validated at the edge.
 */
export function shortcutRoutes(
  store: ConfigStore,
  bus: EventBus,
  monitor: ShortcutMonitor,
  icons: ShortcutIcons,
): Hono {
  /** Refresh the snapshot (instant path), warm metadata in the background, respond. */
  async function refreshAndRespond(c: Context, status: 200 | 201): Promise<Response> {
    const shortcuts = await monitor.refresh();
    // Background metadata warming pushes a follow-up snapshot over SSE; a failure
    // (network, disk) must never reject into the void and crash the daemon.
    void monitor.warm().catch(() => {});
    return c.json({ shortcuts } satisfies ShortcutsResponse, status);
  }

  return new Hono()
    .get("/", (c) => c.json({ shortcuts: monitor.shortcuts } satisfies ShortcutsResponse))
    .get("/icons/:hash", async (c) => {
      const icon = await icons.iconFile(c.req.param("hash"));
      if (!icon) return c.json({ error: "icon not found", code: "not_found" }, 404);
      return new Response(Bun.file(icon.path), {
        headers: {
          // Allow-listed type from the cache (never the remote header), no sniffing,
          // and a sandboxed CSP so even a mislabelled file cannot run script.
          "content-type": icon.contentType,
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; sandbox",
          // Content-addressed by the source URL's hash; safe to cache hard.
          "cache-control": "public, max-age=86400",
        },
      });
    })
    .post("/", async (c) => {
      try {
        const input = validateShortcutCreate(await jsonBody(c));
        const { config, shortcut } = await store.addShortcut(input);
        monitor.trust(shortcut); // owner-created through the UI: local hosts allowed
        bus.publish({ type: "config", data: config });
        return await refreshAndRespond(c, 201);
      } catch (err) {
        return errorResponse(c, err);
      }
    })
    .post("/:id/launch", async (c) => {
      const shortcut = await store.findShortcut(c.req.param("id"));
      if (!shortcut) return c.json({ error: "no shortcut with that id", code: "not_found" }, 404);
      // Utility shortcuts are opened client-side (modal); the browser never calls this.
      if (shortcut.kind === "utility") {
        return c.json({ error: "utility shortcuts open client-side", code: "client_launch" }, 400);
      }
      try {
        await launchShortcut(shortcut.kind, shortcut.target);
        return c.json({ ok: true });
      } catch (err) {
        if (err instanceof LaunchError) {
          return c.json({ error: err.message, code: "launch_failed" }, 400);
        }
        throw err;
      }
    })
    .put("/order", async (c) => {
      try {
        const ids = validateShortcutOrder(await jsonBody(c));
        const config = await store.reorderShortcuts(ids);
        bus.publish({ type: "config", data: config });
        return await refreshAndRespond(c, 200);
      } catch (err) {
        return errorResponse(c, err);
      }
    })
    .patch("/:id", async (c) => {
      try {
        const patch = validateShortcutPatch(await jsonBody(c));
        const current = await store.findShortcut(c.req.param("id"));
        if (!current) {
          return c.json({ error: "no shortcut with that id", code: "not_found" }, 404);
        }
        checkPatchTarget(patch, current);
        const config = await store.updateShortcut(c.req.param("id"), patch);
        if (!config) {
          return c.json({ error: "no shortcut with that id", code: "not_found" }, 404);
        }
        const updated = config.shortcuts.find((s) => s.id === c.req.param("id"));
        if (updated) monitor.trust(updated); // owner-edited through the UI
        bus.publish({ type: "config", data: config });
        return await refreshAndRespond(c, 200);
      } catch (err) {
        return errorResponse(c, err);
      }
    })
    .delete("/:id", async (c) => {
      const config = await store.removeShortcut(c.req.param("id"));
      bus.publish({ type: "config", data: config });
      return await refreshAndRespond(c, 200);
    });
}
