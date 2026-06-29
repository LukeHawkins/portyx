import { join } from "node:path";
import {
  configRoutes,
  eventRoutes,
  healthRoutes,
  serviceRoutes,
  shortcutRoutes,
  wallpaperRoutes,
} from "@daemon/routes";
import {
  ConfigStore,
  EventBus,
  ServiceMonitor,
  ShortcutIcons,
  ShortcutMonitor,
  WallpaperStore,
} from "@daemon/services";
import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { cors } from "hono/cors";

/** The Vite dev server origin — the only cross-origin caller the daemon allows. */
const DEV_WEB_ORIGIN = "http://localhost:5173";

export interface AppOptions {
  /**
   * Absolute path to the built SPA (`apps/web/dist`). When set, the daemon
   * serves it (single-origin prod). Left unset in dev, where Vite serves it.
   */
  webDist?: string;
  /**
   * Wallpaper store. Defaults to one reading WALLPAPERS_DIR; tests inject one
   * pointed at a throwaway directory.
   */
  wallpapers?: WallpaperStore;
  /**
   * Localhost status engine. Defaults to one backed by the real probes; tests
   * inject one with fake probes (and never call `start()`, so no timers spin).
   */
  monitor?: ServiceMonitor;
  /**
   * Shortcut favicon/title cache. Defaults to one under `~/Library/Caches`; tests
   * inject one pointed at a throwaway dir with a fake fetch.
   */
  shortcutIcons?: ShortcutIcons;
  /** Shortcut resolver. Defaults to one over `shortcutIcons`; tests may inject. */
  shortcutMonitor?: ShortcutMonitor;
}

/**
 * Build the daemon's Hono app from its dependencies. Taking the store and bus as
 * arguments keeps it testable — tests point the store at a throwaway directory
 * without touching the real config.
 */
export function createApp(store: ConfigStore, bus: EventBus, options: AppOptions = {}): Hono {
  const app = new Hono();
  const wallpapers = options.wallpapers ?? new WallpaperStore();
  const monitor = options.monitor ?? new ServiceMonitor(store, bus);
  const shortcutIcons = options.shortcutIcons ?? new ShortcutIcons();
  const shortcutMonitor = options.shortcutMonitor ?? new ShortcutMonitor(store, bus, shortcutIcons);

  // Dev only: the Vite dev server (5173) calls the daemon cross-origin. In prod
  // the SPA is same-origin so this never fires; either way it's locked to one origin.
  app.use("/api/*", cors({ origin: DEV_WEB_ORIGIN }));

  app.route("/api/health", healthRoutes());
  app.route("/api/config", configRoutes(store, bus));
  app.route("/api/events", eventRoutes(store, bus, monitor, shortcutMonitor));
  app.route("/api/services", serviceRoutes(store, bus, monitor));
  app.route("/api/shortcuts", shortcutRoutes(store, bus, shortcutMonitor, shortcutIcons));
  app.route("/api/wallpapers", wallpaperRoutes(wallpapers));

  // Prod: serve the built SPA, falling back to index.html for client-side routes.
  if (options.webDist) {
    const indexHtml = join(options.webDist, "index.html");
    app.use("/*", serveStatic({ root: options.webDist }));
    app.get("/*", (c) => {
      // Unknown API paths are a real 404; everything else is a SPA route.
      if (c.req.path.startsWith("/api/")) return c.notFound();
      return new Response(Bun.file(indexHtml), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    });
  }

  return app;
}

// Shared singletons for the running daemon (tests build their own via createApp).
const store = new ConfigStore();
const bus = new EventBus();

/**
 * The running daemon's status engine. Exported so the server entry starts its
 * scan loop after binding — construction is inert (no timers), so importing this
 * module in tests never spins a real `lsof` loop.
 */
export const monitor = new ServiceMonitor(store, bus);

// One favicon/title cache shared by the route (serves icons) and the monitor
// (warms + resolves them), so a warmed favicon is the one the route can serve.
const shortcutIcons = new ShortcutIcons();

/**
 * The running daemon's shortcut resolver. Exported so the server entry warms its
 * favicon/title cache after binding. Inert until then (no fetches at construction).
 */
export const shortcutMonitor = new ShortcutMonitor(store, bus, shortcutIcons);

// Resolve the SPA bundle relative to this file so it's correct regardless of the
// process working directory (launchd runs the daemon from `apps/daemon`).
const webDist = process.env.PORTYX_WEB_DIST ?? join(import.meta.dir, "../../web/dist");

/**
 * The daemon's app. Exported so the server entry binds it and tests exercise
 * routes via `app.request(...)` without binding a port. The SPA is only served
 * in production; in dev Vite owns it and proxies `/api` here.
 */
export const app = createApp(store, bus, {
  monitor,
  shortcutIcons,
  shortcutMonitor,
  webDist: process.env.NODE_ENV === "production" ? webDist : undefined,
});
