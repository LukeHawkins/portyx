import { join } from "node:path";
import { type EmbeddedSpa, embeddedSpa } from "@daemon/build-info";
import { diskSpaHandler, embeddedSpaHandler } from "@daemon/embedded-spa";
import {
  aiRoutes,
  appRoutes,
  configRoutes,
  DEV_WEB_ORIGIN,
  eventRoutes,
  healthRoutes,
  historyRoutes,
  iconRoutes,
  locationRoutes,
  nowPlayingRoutes,
  requestGuard,
  type SpawnFn,
  serviceRoutes,
  shortcutRoutes,
  systemRoutes,
  themeRoutes,
  todoRoutes,
  updateRoutes,
  validateConfigExport,
  wallpaperRoutes,
  weatherRoutes,
  widgetFetchRoutes,
  widgetFrameRoutes,
  widgetRoutes,
} from "@daemon/routes";
import {
  AiTokenStore,
  BackupService,
  ConfigStore,
  ConfigWatcher,
  defaultRuntimeLoader,
  EventBus,
  effectiveWallpapersDir,
  HistoryStore,
  IconCatalog,
  NowPlayingMonitor,
  type RuntimeLoader,
  ServiceMonitor,
  ShortcutIcons,
  ShortcutMonitor,
  ThemeService,
  TodoStore,
  TodoSync,
  UpdateCheck,
  WallpaperStore,
  WeatherService,
  WidgetStore,
} from "@daemon/services";
import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";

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
  /**
   * Daily update check. Defaults to one over the real GitHub request (inert until `start()`);
   * tests inject one with a fake fetch.
   */
  updateCheck?: UpdateCheck;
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
  /**
   * User widgets (`<rice>/widgets/`). Defaults to one over `PORTYX_RICE_DIR` that reads
   * `disabledWidgets` from settings (inert until `start()`); tests inject one pointed at a
   * throwaway folder.
   */
  widgets?: WidgetStore;
  /**
   * Reads the widget frame runtime (`widget-runtime.js` of the web build). Defaults to the same
   * order as the SPA: `PORTYX_WEB_DIST`, the embedded SPA, then `apps/web/dist`. Tests inject one.
   */
  widgetRuntime?: RuntimeLoader;
}

/** Default cap for an `/api` write body. Routes that need more are listed in `BODY_LIMIT_OVERRIDES`. */
export const API_BODY_LIMIT = 256 * 1024;
/** `/api` paths with their own, larger limit (set in the route itself): config import and the AI proxy (its route sets 1 MB). */
const BODY_LIMIT_OVERRIDES = [/^\/api\/config\/import$/, /^\/api\/ai\/v1\//];

/** Cap for `PUT /api/ai/token`. */
const AI_TOKEN_BODY_LIMIT = 8 * 1024;

const SPA_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; object-src 'none'; frame-ancestors 'none'; frame-src 'self'";

/**
 * Security headers on every response, API and SSE included: `nosniff`, `Referrer-Policy`, CORP,
 * `X-Frame-Options` and COOP. SPA documents also get the CSP. A header a route already set (the icon, artwork and
 * wallpaper routes carry their own CSP and CORP) is kept.
 */
function securityHeaders(): MiddlewareHandler {
  return async (c, next) => {
    await next();
    const api = c.req.path.startsWith("/api/") || c.req.path === "/api";
    const set = (name: string, value: string) => {
      if (!c.res.headers.has(name)) c.res.headers.set(name, value);
    };
    set("X-Content-Type-Options", "nosniff");
    set("Referrer-Policy", "no-referrer");
    set("Cross-Origin-Resource-Policy", "same-origin");
    set("X-Frame-Options", "DENY");
    set("Cross-Origin-Opener-Policy", "same-origin");
    if (!api) set("Content-Security-Policy", SPA_CSP);
  };
}

/** The widget store for a config store: `disabledWidgets` is read from its settings. */
export function createWidgetStore(
  store: ConfigStore,
  runtime: RuntimeLoader = defaultRuntimeLoader(),
): WidgetStore {
  return new WidgetStore({
    runtime,
    disabled: async () => (await store.read()).settings.disabledWidgets ?? [],
  });
}

/**
 * The backup service for a store: validation rules come from the import validator. A backup also
 * holds the rice files of `riceDir` (default: the rice folder of this Mac).
 */
export function createBackupService(store: ConfigStore, riceDir?: string): BackupService {
  return new BackupService(store, {
    validate: validateConfigExport,
    ...(riceDir !== undefined ? { riceDir: () => riceDir } : {}),
  });
}

/**
 * Build the daemon's Hono app from its dependencies. Taking the store and bus as
 * arguments keeps it testable — tests point the store at a throwaway directory
 * without touching the real config.
 */
export function createApp(store: ConfigStore, bus: EventBus, options: AppOptions = {}): Hono {
  const app = new Hono();
  app.use("*", securityHeaders());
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
  const history = options.history ?? new HistoryStore();
  const updateCheck = options.updateCheck ?? new UpdateCheck(store);
  const theme = options.theme ?? new ThemeService();
  const aiTokens = options.aiTokens ?? new AiTokenStore();
  const widgetRuntime = options.widgetRuntime ?? defaultRuntimeLoader();
  const widgets = options.widgets ?? createWidgetStore(store, widgetRuntime);
  // The rice folder the config routes read and write is the folder the widget store watches.
  const backup = options.backup ?? createBackupService(store, widgets.folder);
  // A change of `disabledWidgets` flips the `enabled` flags and pushes the list again.
  store.onSettingsChange(async (prev, next) => {
    if (JSON.stringify(prev.disabledWidgets ?? []) !== JSON.stringify(next.disabledWidgets ?? [])) {
      await widgets.refreshEnabled();
    }
  });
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
  // The one security guard: the Host check runs on every request (the SPA too, so a
  // DNS-rebinding page cannot read it). Origin and content type checks guard the writes.
  app.use("*", requestGuard());
  app.onError((err, c) => {
    // A thrown HTTPException carries its own response (e.g. 503 read_only).
    if (err instanceof HTTPException) return err.getResponse();
    // Log the error name and the route only: a message can hold a token or a request value.
    console.error(`unhandled ${err instanceof Error ? err.name : "error"} on ${c.req.path}`);
    return c.json({ error: "internal error", code: "internal_error" }, 500);
  });

  // One body limit for /api writes. The import and AI routes set a larger limit themselves.
  const defaultBodyLimit = bodyLimit({
    maxSize: API_BODY_LIMIT,
    onError: (c) =>
      c.json({ error: "request body is larger than 256 KB", code: "payload_too_large" }, 413),
  });
  // A token is at most 4 KB: the token route gets 8 KB, not the 256 KB default.
  app.use(
    "/api/ai/token",
    bodyLimit({
      maxSize: AI_TOKEN_BODY_LIMIT,
      onError: (c) =>
        c.json({ error: "request body is larger than 8 KB", code: "payload_too_large" }, 413),
    }),
  );
  app.use("/api/*", (c, next) =>
    BODY_LIMIT_OVERRIDES.some((re) => re.test(c.req.path)) ? next() : defaultBodyLimit(c, next),
  );

  app.route("/api/ai", aiRoutes(store, aiTokens, options.aiFetch));
  app.route("/api/apps", appRoutes());
  app.route(
    "/api/health",
    healthRoutes(() => store.healthWarnings()),
  );
  // Icons resolved on the daemon (PLAN.md Phase 14 Part A): no catalog in the browser.
  app.route("/api/icons", iconRoutes(new IconCatalog()));
  // Place search for the Settings location field and the first-run card (Open-Meteo, HTTPS).
  app.route("/api/location", locationRoutes());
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
        // Rice files may have arrived: read them now, without waiting for the file watchers.
        await theme.reload();
        await widgets.reload();
      },
      async () => (await wallpapers.listing()).wallpapers,
      aiTokens,
      widgets.folder,
    ),
  );
  app.route(
    "/api/events",
    eventRoutes(
      store,
      bus,
      monitor,
      shortcutMonitor,
      nowPlaying,
      weather,
      todos,
      theme,
      {},
      widgets,
    ),
  );
  app.route("/api/services", serviceRoutes(store, bus, monitor));
  app.route("/api/shortcuts", shortcutRoutes(store, bus, shortcutMonitor, shortcutIcons));
  app.route("/api/nowplaying", nowPlayingRoutes(nowPlaying));
  app.route("/api/system", systemRoutes(options.spawn, options.dialogTimeoutMs));
  app.route("/api", themeRoutes(theme, options.spawn));
  app.route("/api/todos", todoRoutes(todos));
  app.route("/api/update", updateRoutes(updateCheck));
  app.route("/api/wallpapers", wallpaperRoutes(wallpapers));
  app.route("/api/weather", weatherRoutes(weather));
  app.route("/api/widgets", widgetRoutes(widgets));
  app.route("/api/widgets", widgetFetchRoutes(widgets));
  // Sandboxed widget frames and their runtime. Before the SPA catch-all below, which would answer them with index.html.
  app.route("/widgets", widgetFrameRoutes(widgets, widgetRuntime));

  // Prod: serve the built SPA, falling back to index.html for client-side routes.
  // From disk when webDist is set, else from the files embedded in the binary.
  const spaSource = options.webDist ?? options.embeddedSpa;
  if (spaSource) {
    // Compress files that have no precompressed sibling (the handlers negotiate `.br`/`.gz`).
    app.use("/*", compress());

    // Vite content-hashes every asset filename, so they are safe to cache forever. The
    // handlers set this on `/assets/*` and `no-cache` on everything else.
    app.get(
      "/*",
      typeof spaSource === "object" ? embeddedSpaHandler(spaSource) : diskSpaHandler(spaSource),
    );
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
 * The running daemon's daily update check. The server entry calls `start()` after binding; inert
 * until then (no timer, no request), so importing this module in tests never calls GitHub.
 */
export const updateCheck = new UpdateCheck(store);

/**
 * The running daemon's theme file service (`<rice dir>/theme.css`). The server entry calls
 * `start()` after binding (one watcher) and publishes each change as a `theme` event.
 */
export const theme = new ThemeService();
theme.onChange((state) => bus.publish({ type: "theme", data: state }));
// A changed theme file also causes a (debounced) backup, because backups hold the rice files.
theme.onChange(() => backup.noteRiceChange());

/**
 * The running daemon's user widgets (`<rice dir>/widgets/`). The server entry calls `start()`
 * after binding (two watchers) and each change is published as a `widgets` event.
 */
export const widgets = createWidgetStore(store);
widgets.onChange((response) => bus.publish({ type: "widgets", data: response }));
// A changed widget file also causes a (debounced) backup, because backups hold the rice files.
widgets.onChange(() => backup.noteRiceChange());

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
  updateCheck,
  theme,
  widgets,
  webDist: isProduction ? webDist : undefined,
  embeddedSpa: isProduction && !webDist ? (embedded ?? undefined) : undefined,
});
