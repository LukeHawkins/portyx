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
 * Trust: a widget is the user's own code. When it is on, it runs in the dashboard page with full
 * page power: every /api route, the whole DOM, and it can send data out by navigation,
 * window.open or WebRTC (connect-src does not stop these). The proxy limits only what it READS
 * from the network, to the HTTPS hosts its manifest lists. Widgets that arrive by import or
 * restore start off, so planted code never runs without the user's click.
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

/** Route prefix for compiled widget modules: `GET /widgets/<id>.js?v=<hash>` (same origin, CSP-safe). */
export const WIDGET_MODULE_PREFIX = "/widgets/";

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
  /** The compiled module, cache-busted by a content hash; null when it did not compile. */
  moduleUrl: string | null;
  /** Why it cannot load (manifest, compile or size error), as one plain sentence; else null. */
  error: string | null;
}

/** `GET /api/widgets`, and the payload of the `widgets` SSE event. */
export interface WidgetsResponse {
  /** Absolute path of `<rice>/widgets`, so the UI and the guides can name it. */
  dir: string;
  widgets: WidgetInfo[];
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
