/**
 * User widgets contract. A widget is a tile the user (or the user's AI) writes in the rice
 * folder (`PORTYX_RICE_DIR`, default `~/.config/portyx/`). The installed binary compiles it at
 * runtime, so a Homebrew install needs no source tree and no Bun. `brew upgrade` never touches
 * the rice folder, so widgets survive updates.
 *
 * Layout on disk:
 *   <rice>/widgets/<id>/tile.tsx     the tile: a default-exported React component
 *   <rice>/widgets/<id>/widget.json  the manifest (WidgetManifest)
 *   <rice>/AGENTS.md, CLAUDE.md, widgets/portyx.d.ts   generated guides and kit types
 *
 * A widget may import only `react`, `react/jsx-runtime` and `portyx` (the kit). The compiled
 * module reads them from `window[WIDGET_KIT_GLOBAL]`, so it bundles no copy of React.
 *
 * Sandbox: every widget runs in its own sandboxed frame (`sandbox="allow-scripts"`, an opaque
 * origin) served at WIDGET_FRAME_PATH. The frame document loads the cached runtime
 * (WIDGET_RUNTIME_PATH: Preact-based React-compatible runtime plus the kit) and inlines the compiled
 * widget; its CSP allows no network (`connect-src 'none'`), no remote images, the runtime URL and
 * the inline widget script by hash only. The frame cannot touch the dashboard page, its
 * storage, the local API or any other widget. It talks to the page only through the bridge
 * messages below: data through the proxy (only the HTTPS hosts its manifest lists), its content
 * height, opening an http(s) link in a new tab on a click inside that widget (at most 1 tab per
 * click), and the theme tokens and visibility it receives. The sandbox is not total. A widget can
 * still send small amounts of data to any host (WebRTC, link preconnect or dns-prefetch: the CSP
 * does not cover them in WebKit; the runtime removes them as a best effort), move the tab in its
 * history, and freeze the dashboard tab with a loop (frames share the page thread). It cannot
 * read, navigate or speak for another widget. The compiled widget holds no folder path. Widgets that arrive by import or restore start off, so planted code never runs
 * without the user's click.
 */

/** Folder inside the rice folder that holds one sub-folder per widget. */
export const WIDGETS_DIR = "widgets";

/** The tile source file inside a widget folder. */
export const WIDGET_ENTRY = "tile.tsx";

/** The manifest file inside a widget folder. */
export const WIDGET_MANIFEST = "widget.json";

/** Generated kit types the daemon writes into `<rice>/widgets/`, for editors and AIs. */
export const WIDGET_TYPES_FILE = "portyx.d.ts";

/** A widget id is its folder name: lowercase letters, digits and dashes, starting with a letter. */
export const WIDGET_ID_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;

/** Larger tile sources or manifests are refused with an error. */
export const WIDGET_SOURCE_MAX_BYTES = 256 * 1024;

/** At most this many widgets load; extra folders are listed with an error. */
export const WIDGETS_MAX = 24;

/** The window property that holds the kit (React, the jsx runtime, components, hooks). */
export const WIDGET_KIT_GLOBAL = "__portyxKit";

/** Route prefix for widget assets. */
export const WIDGET_MODULE_PREFIX = "/widgets/";

/**
 * The sandboxed frame document of one widget: `GET /widgets/<id>/frame?v=<hash>`. It inlines the
 * runtime and the compiled widget and carries its own CSP (`frame-ancestors 'self'`).
 */
export const WIDGET_FRAME_PATH = (id: string) => `/widgets/${id}/frame`;

/**
 * The runtime bundle the web build emits at this stable path in its dist folder: a small
 * React-compatible runtime (Preact through preact/compat, for speed and memory), the kit over the
 * bridge, and the bootstrap. The daemon serves it ONCE as a cached asset at WIDGET_RUNTIME_PATH
 * (it holds no user data, so sandboxed frames may load it); frames do not inline it.
 */
export const WIDGET_RUNTIME_ASSET = "widget-runtime.js";

/** Where frames load the runtime from: `GET /widgets/runtime.js?v=<hash>` (immutable cache). */
export const WIDGET_RUNTIME_PATH = "/widgets/runtime.js";

/**
 * The React API names a widget may import from "react" (named or through the default export).
 * The frame runtime provides exactly these (Preact through preact/compat); the daemon compiler
 * refuses any other name with "react has no export X in portyx widgets".
 */
export const WIDGET_REACT_NAMES = [
  "Children",
  "Component",
  "Fragment",
  "PureComponent",
  "StrictMode",
  "cloneElement",
  "createContext",
  "createElement",
  "createRef",
  "forwardRef",
  "isValidElement",
  "memo",
  "startTransition",
  "useCallback",
  "useContext",
  "useDebugValue",
  "useDeferredValue",
  "useEffect",
  "useId",
  "useImperativeHandle",
  "useInsertionEffect",
  "useLayoutEffect",
  "useMemo",
  "useReducer",
  "useRef",
  "useState",
  "useSyncExternalStore",
  "useTransition",
  "version",
] as const;

/** The global the compiled widget (IIFE) assigns its default export to inside the frame. */
export const WIDGET_EXPORT_GLOBAL = "__portyxWidget";

/** The `sandbox` attribute value of every widget frame. Nothing else is allowed. */
export const WIDGET_FRAME_SANDBOX = "allow-scripts";

/**
 * Design tokens the page sends into each frame (computed values from the page root), so a widget
 * matches the active theme. theme.css reaches inside a widget only through these.
 */
export const WIDGET_TOKENS = [
  "--background",
  "--foreground",
  "--muted-foreground",
  "--accent",
  "--accent-foreground",
  "--border",
  "--glass-fill",
  "--destructive",
  "--radius",
  "--font-sans",
  "--font-display",
  "--font-mono",
] as const;

/** Messages from a widget frame to the page (postMessage). The page maps the frame to its id. */
export type WidgetFrameMessage =
  | { type: "ready" }
  | { type: "fetch"; reqId: number; url: string }
  | { type: "resize"; height: number }
  | { type: "open"; url: string };

/** Messages from the page to a widget frame. */
export type WidgetHostMessage =
  | {
      type: "init";
      id: string;
      title: string;
      tokens: Record<string, string>;
      colorScheme: "dark" | "light";
      hidden: boolean;
    }
  | { type: "tokens"; tokens: Record<string, string>; colorScheme: "dark" | "light" }
  | { type: "visibility"; hidden: boolean }
  | {
      type: "fetch-result";
      reqId: number;
      ok: boolean;
      status: number;
      data?: unknown;
      error?: string;
      retryAfter?: number;
    };

/** The proxy limit for one outside response a widget reads. */
export const WIDGET_FETCH_MAX_BYTES = 1024 * 1024;

/**
 * Built-in tiles a widget may take the place of. Replacing "clock" swaps only the clock face
 * (greeting, time, date): the search bar and the controls strip (the Settings button) stay, so a
 * widget can never lock the user out of Settings.
 */
export const REPLACEABLE_TILES = [
  "clock",
  "todo",
  "localhost",
  "quick-launch",
  "weather",
  "now-playing",
  "shortcuts",
] as const;
export type ReplaceableTile = (typeof REPLACEABLE_TILES)[number];

/** The dashboard column a new widget joins (at the end) when it replaces nothing. */
export const WIDGET_SLOTS = ["left", "centre", "right"] as const;
export type WidgetSlot = (typeof WIDGET_SLOTS)[number];

/** `<rice>/widgets/<id>/widget.json`. Unknown keys are refused, so a typo shows as an error. */
export interface WidgetManifest {
  /** Shown in the tile header and in Settings. 1 to 40 characters. */
  title: string;
  /** Optional header icon: "lucide:<Name>" (Lucide) or "si:<slug>" (Simple Icons). */
  icon?: string;
  /** Column to join when the widget replaces nothing. Default "right". */
  slot?: WidgetSlot;
  /** A built-in tile this widget takes the place of; that tile is then not shown. */
  replaces?: ReplaceableTile;
  /**
   * Exact HTTPS host names the widget may read through the daemon proxy, for example
   * "api.coingecko.com". No wildcards, no ports, no IP addresses. Default: none.
   */
  hosts?: string[];
}

/** One widget as the dashboard sees it. */
export interface WidgetInfo {
  /** The folder name. */
  id: string;
  /** The parsed manifest, or null when it is missing or invalid (see `error`). */
  manifest: WidgetManifest | null;
  /** False when the user switched it off in Settings (`settings.disabledWidgets`). */
  enabled: boolean;
  /**
   * The sandboxed frame document (WIDGET_FRAME_PATH plus `?v=<content hash>`); null when the widget
   * did not compile. The dashboard loads it in an iframe with `sandbox="allow-scripts"`.
   */
  frameUrl: string | null;
  /** Why it cannot load (manifest, compile or size error), as one plain sentence; else null. */
  error: string | null;
}

/** `GET /api/widgets`, and the payload of the `widgets` SSE event. */
export interface WidgetsResponse {
  /** Absolute path of `<rice>/widgets`, so the UI and the guides can name it. */
  dir: string;
  widgets: WidgetInfo[];
  /**
   * Set when widgets are turned off for this daemon by an environment variable (managed Macs).
   * Then `widgets` is empty and no widget loads or runs.
   */
  disabledBy?: "PORTYX_WIDGETS";
}

/**
 * `GET /api/widgets/<id>/fetch?url=<https url>`: the daemon reads the URL for the widget when its
 * host is in the manifest `hosts`. GET only, no cookies or auth headers forwarded, public
 * addresses only, at most WIDGET_FETCH_MAX_BYTES, and a timeout. Errors use the repo shape
 * `{ error, code }` with these codes.
 */
export type WidgetFetchErrorCode =
  | "unknown_widget"
  | "widget_disabled"
  | "bad_url"
  | "host_not_allowed"
  | "upstream_failed"
  | "too_large"
  | "rate_limited";

/** Options for the kit's `useFetchJson` hook. */
export interface FetchJsonOptions {
  /** Refetch every this many seconds (minimum 15). Omit to fetch once. */
  every?: number;
}

/** The result of the kit's `useFetchJson` hook. */
export interface FetchJsonResult<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  /** Fetch again now. */
  refresh: () => void;
}
