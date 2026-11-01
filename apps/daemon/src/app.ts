import { join } from "node:path";
import { type EmbeddedSpa, embeddedSpa } from "@daemon/build-info";
import { embeddedSpaHandler } from "@daemon/embedded-spa";
import {
  aiRoutes,
  appRoutes,
  configRoutes,
  DEV_WEB_ORIGIN,
  eventRoutes,
  healthRoutes,
  historyRoutes,
  nowPlayingRoutes,
  requestGuard,
  type SpawnFn,
  serviceRoutes,
  shortcutRoutes,
  systemRoutes,
  themeRoutes,
  todoRoutes,
  validateConfigExport,
  wallpaperRoutes,
  weatherRoutes,
} from "@daemon/routes";
import {
  AiTokenStore,
  BackupService,
  ConfigStore,
  ConfigWatcher,
  EventBus,
  effectiveWallpapersDir,
  HistoryStore,
  NowPlayingMonitor,
  ServiceMonitor,
  ShortcutIcons,
  ShortcutMonitor,
  ThemeService,
  TodoStore,
  TodoSync,
  WallpaperStore,
  WeatherService,
} from "@daemon/services";
import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { compress } from "hono/compress";
import { cors } from "hono/cors";

export interface AppOptions {
  /**
   * Absolute path to the built SPA (`apps/web/dist`). When set, the daemon
   * serves it (single-origin prod). Left unset in dev, where Vite serves it.
   */
  webDist?: string;
  /**
   * The SPA embedded in the compiled binary (see `build-info.ts`). Used only when
   * `webDist` is unset, so `PORTYX_WEB_DIST` still overrides it.
   */
  embeddedSpa?: EmbeddedSpa;
  /**
   * Wallpaper store. Defaults to one reading the folder from settings (fallback env WALLPAPERS_DIR); tests inject one
   * pointed at a throwaway directory.
   */
  wallpapers?: WallpaperStore;
  /** Runs `osascript` for the folder dialog. Tests inject a fake so no dialog opens. */
  spawn?: SpawnFn;
  /** Folder dialog kill timeout in ms. Defaults to 120 s; tests shorten it. */
  dialogTimeoutMs?: number;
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
  /**
   * Now Playing engine. Defaults to one backed by the real `media-control`
   * probes; tests inject one with fakes (and never call `start()`).
   */
  nowPlaying?: NowPlayingMonitor;
  /**
   * Weather service. Defaults to one fetching from Open-Meteo; tests inject one
   * with a fake fetchFn (and never call `start()`, so no network calls spin).
   */
  weather?: WeatherService;
  /**
   * To-do sync engine. Defaults to one backed by the real `osascript`/Reminders
   * probes and a disk `TodoStore`; tests inject one with a fake probe + a throwaway
   * store (and never call `start()`, so no `osascript` runs).
   */
  todos?: TodoSync;
  /**
   * Config backup service. Defaults to one over `store` (inert until `start()`, so
   * tests never subscribe or write); tests inject one with a throwaway folder.
   */
  backup?: BackupService;
  /** AI token store. Defaults to one next to `config.json`; tests inject a throwaway one. */
  aiTokens?: AiTokenStore;
  /** `fetch` used by the AI proxy. Defaults to the global `fetch`; tests may inject. */
  aiFetch?: typeof fetch;
  /** Search history store. Defaults to one next to `config.json`; tests inject a throwaway one. */
  history?: HistoryStore;
  /**
   * Theme file service. Defaults to one over `PORTYX_RICE_DIR` (inert until `start()`);
   * tests inject one pointed at a throwaway folder.
   */
  theme?: ThemeService;
}

/** The backup service for a store: validation rules come from the import validator. */
export function createBackupService(store: ConfigStore): BackupService {
  return new BackupService(store, { validate: validateConfigExport });
}

/**
 * Build the daemon's Hono app from its dependencies. Taking the store and bus as
 * arguments keeps it testable — tests point the store at a throwaway directory
 * without touching the real config.
 */
export function createApp(store: ConfigStore, bus: EventBus, options: AppOptions = {}): Hono {
  const app = new Hono();
  // Read the folder from settings on every request, so a change needs no restart.
  const wallpapers =
    options.wallpapers ??
    new WallpaperStore(async () =>
      effectiveWallpapersDir((await store.read()).settings.wallpapersDir),
    );
  const monitor = options.monitor ?? new ServiceMonitor(store, bus);
  const shortcutIcons = options.shortcutIcons ?? new ShortcutIcons();
  const shortcutMonitor = options.shortcutMonitor ?? new ShortcutMonitor(store, bus, shortcutIcons);
  const nowPlaying = options.nowPlaying ?? new NowPlayingMonitor(bus);
  const weather = options.weather ?? new WeatherService(store, bus);
  const todos = options.todos ?? new TodoSync(new TodoStore(), bus);
  const backup = options.backup ?? createBackupService(store);
  const history = options.history ?? new HistoryStore();
  const theme = options.theme ?? new ThemeService();
  const aiTokens = options.aiTokens ?? new AiTokenStore();
  // Switching search history off deletes what was stored.
  store.onSettingsChange(async (prev, next) => {
    if (prev.searchHistory && !next.searchHistory) await history.clear();
  });

  // Dev only: the Vite dev server (37293) calls the daemon cross-origin. In production
  // no CORS header is sent at all, so a page on the dev port can never read live data.
  // NODE_ENV is read per request, like the write rule in request-guard.ts.
  const devCors = cors({ origin: DEV_WEB_ORIGIN });
  app.use("/api/*", (c, next) =>
    process.env.NODE_ENV === "production" ? next() : devCors(c, next),
  );
  // The one security guard: Host, Origin and content type checks for every /api route.
  app.use("/api/*", requestGuard());

  app.route("/api/ai", aiRoutes(store, aiTokens, options.aiFetch));
  app.route("/api/apps", appRoutes());
  app.route("/api/health", healthRoutes());
  app.route("/api/history", historyRoutes(store, history));
  app.route(
    "/api/config",
    configRoutes(
      store,
      bus,
      backup,
      async () => {
        // After a wholesale replace, re-scan like the service/shortcut CRUD routes do.
        await monitor.refresh();
        await shortcutMonitor.refresh();
        void shortcutMonitor.warm().catch(() => {});
      },
      async () => (await wallpapers.listing()).wallpapers,
    ),
  );
  app.route(
    "/api/events",
    eventRoutes(store, bus, monitor, shortcutMonitor, nowPlaying, weather, todos, theme),
  );
  app.route("/api/services", serviceRoutes(store, bus, monitor));
  app.route("/api/shortcuts", shortcutRoutes(store, bus, shortcutMonitor, shortcutIcons));
  app.route("/api/nowplaying", nowPlayingRoutes(nowPlaying));
  app.route("/api/system", systemRoutes(options.spawn, options.dialogTimeoutMs));
  app.route("/api", themeRoutes(theme));
  app.route("/api/todos", todoRoutes(todos));
  app.route("/api/wallpapers", wallpaperRoutes(wallpapers));
  app.route("/api/weather", weatherRoutes(weather));

  // Prod: serve the built SPA, falling back to index.html for client-side routes.
  // From disk when webDist is set, else from the files embedded in the binary.
  const spaSource = options.webDist ?? options.embeddedSpa;
  if (spaSource) {
    // Compress JS/CSS for the first cold load (browser caches the result after).
    app.use("/*", compress());

    // Vite content-hashes every asset filename — safe to cache forever.
    app.use("/assets/*", async (c, next) => {
      await next();
      if (c.res.status === 200) {
        c.res.headers.set("Cache-Control", "public, max-age=31536000, immutable");
      }
    });

    if (typeof spaSource === "object") {
      app.get("/*", embeddedSpaHandler(spaSource));
    } else {
      const indexHtml = join(spaSource, "index.html");
      app.use("/*", serveStatic({ root: spaSource }));
      app.get("/*", (c) => {
        // Unknown API paths are a real 404; everything else is a SPA route.
        if (c.req.path.startsWith("/api/")) return c.notFound();
        // A missing hashed asset is a 404, never index.html under the immutable header.
        if (c.req.path.startsWith("/assets/")) return c.notFound();
        return new Response(Bun.file(indexHtml), {
          headers: {
            "content-type": "text/html; charset=utf-8",
            // Always revalidate — references the hashed asset filenames which change on rebuild.
            "Cache-Control": "no-cache",
          },
        });
      });
    }
  }

  return app;
}

// Shared singletons for the running daemon (tests build their own via createApp).
export const store = new ConfigStore();

/**
 * The running daemon's event bus. Exported so the server entry can gate the poll
 * loops on subscriber activity (start on first SSE client, stop on the last).
 */
export const bus = new EventBus();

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

/**
 * The running daemon's Now Playing engine. Exported so the server entry starts
 * its `media-control stream` subscription after binding — inert until then (no
 * `media-control` calls at construction), so importing this module in tests
 * spins no real stream.
 */
export const nowPlaying = new NowPlayingMonitor(bus);

/**
 * The running daemon's weather service. Exported so the server entry starts its
 * refresh loop after binding — inert until then (no network calls at construction),
 * so importing this module in tests never fires a real Open-Meteo request.
 */
export const weather = new WeatherService(store, bus);

/**
 * The running daemon's to-do store and Reminders sync engine. The engine is
 * exported so the server entry can gate its poll loop on tab activity (like the
 * other monitors) — inert until `start()`, so importing this module in tests spins
 * no poll loop and runs no `osascript`.
 */
export const todoStore = new TodoStore();
export const todos = new TodoSync(todoStore, bus);

/**
 * The running daemon's config backup service. The server entry calls `start()` after
 * binding (subscribe to config writes + one check). Inert until then.
 */
export const backup = createBackupService(store);

/**
 * The running daemon's theme file service (`<rice dir>/theme.css`). The server entry calls
 * `start()` after binding (one watcher) and publishes each change as a `theme` event.
 */
export const theme = new ThemeService();
theme.onChange((state) => bus.publish({ type: "theme", data: state }));

/**
 * Live reload for `config.json`: outside edits reach every open tab. After a valid edit the
 * monitors re-scan, like after an import. Started by the server entry; inert until then.
 */
export const configWatcher = new ConfigWatcher(store, bus, {
  afterReload: async () => {
    await monitor.refresh();
    await shortcutMonitor.refresh();
    void shortcutMonitor.warm().catch(() => {});
  },
});

// PORTYX_WEB_DIST wins (dev, the launchd source install, a binary pointed at a
// local build). Else the compiled binary serves its embedded SPA. Else resolve the
// bundle relative to this file, so a source run works from any working directory
// (launchd runs the daemon from `apps/daemon`). In a compiled binary
// `import.meta.dir` is `/$bunfs/root`, so that last fallback is source-only.
const embedded = embeddedSpa();
const webDist =
  process.env.PORTYX_WEB_DIST || (embedded ? undefined : join(import.meta.dir, "../../web/dist"));
const isProduction = process.env.NODE_ENV === "production";

/**
 * The daemon's app. Exported so the server entry binds it and tests exercise
 * routes via `app.request(...)` without binding a port. The SPA is only served
 * in production; in dev Vite owns it and proxies `/api` here.
 */
export const app = createApp(store, bus, {
  monitor,
  shortcutIcons,
  shortcutMonitor,
  nowPlaying,
  weather,
  todos,
  backup,
  theme,
  webDist: isProduction ? webDist : undefined,
  embeddedSpa: isProduction && !webDist ? (embedded ?? undefined) : undefined,
});
