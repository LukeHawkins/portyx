/**
 * The Portyx config contract: the single JSON document the daemon persists and
 * both sides import. A shape change here is a single edit that propagates to the
 * web app and the daemon. See ARCHITECTURE.md "Core Data Model".
 */

import type { TabTarget } from "./keyboard";
import type { HideableTile } from "./looks";
import type { BackgroundSettings } from "./wallpaper";

export type Theme = "dark" | "light";

/** A pinned localhost service. `name` overrides the auto-detected title. */
export interface ServicePin {
  id: string;
  name?: string;
  port: number;
  autoDiscovered: boolean;
  icon?: string;
  /** Optional display group — services sharing a group name are shown in an accordion. */
  group?: string;
}

export type ShortcutKind = "url" | "app" | "utility";

/** A custom launcher: a URL to open, or a native app to `open -a`. */
export interface Shortcut {
  id: string;
  kind: ShortcutKind;
  /** URL for `url` shortcuts, or app name/path for `app` shortcuts. */
  target: string;
  /** Overrides the auto-fetched title. */
  name?: string;
  /** Overrides the auto-fetched favicon. */
  iconUrl?: string;
  /** Structured icon override: "si:<slug>" for Simple Icons, "lucide:<Name>" for Lucide. Takes precedence over iconUrl. */
  icon?: string;
  category: string;
  pinned: boolean;
}

export interface GeoLocation {
  lat: number;
  lon: number;
  /**
   * The place name shown in the Weather tile. An empty string means no location was
   * chosen yet (a fresh install): the daemon fetches no weather and the tile asks the
   * user to set a city.
   */
  label: string;
  /** Whether location is kept in sync via IP-based auto-detection. */
  auto?: boolean;
}

/** Refresh cadences (milliseconds) for the daemon's live state. */
export interface RefreshIntervals {
  /** Service health probe interval. */
  services: number;
  /** Now Playing poll interval. */
  nowPlaying: number;
  /** Weather refresh interval. */
  weather: number;
}

export interface GatewaySettings {
  /** Base URL of the OpenAI-compatible LLM gateway. */
  baseUrl: string;
}

/** Accent colour override. */
export interface AccentColor {
  /** CSS color value for --accent (oklch or hex). */
  accent: string;
  /** CSS color value for --accent-foreground. */
  fg: string;
}

/** User preferences — the live-updating surface that converges across tabs. */
export interface Settings {
  theme: Theme;
  /** Whether shortcut tiles show their text label below the icon. Default true. */
  showShortcutLabels: boolean;
  /** Whether the ambient clock sweep effect is shown on the centre tile. Default true. */
  showClockSweep: boolean;
  /** Accent colour override. Null = default monochrome. Default null. */
  accentColor: AccentColor | null;
  /** Absolute folder for automatic config backups. Null = use PORTYX_BACKUP_DIR, else the default folder `<data dir>/backups` (backup is on by default). Default null. */
  backupDir: string | null;
  /** Display name shown in the UI. Defaults to the OS login username on first run. */
  displayName: string;
  /** What paints behind the dashboard. Default: DEFAULT_BACKGROUND (a gradient). */
  background: BackgroundSettings;
  /** Absolute folder the user picked for wallpaper images. Null = env WALLPAPERS_DIR, else no folder. Default null. */
  wallpapersDir: string | null;
  /** Selected image filename in the wallpapers folder. Shown only when `background.mode` is "image". */
  wallpaper: string | null;
  location: GeoLocation;
  intervals: RefreshIntervals;
  gateway: GatewaySettings;
  /** Scrim darkness multiplier. 1.0 = default design values; 0 = transparent; 2.0 = double. */
  overlayOpacity: number;
  /**
   * Whether portyx remembers what the user opens and searches through it (`history.json`).
   * Default true. Setting it to false stops recording and deletes the stored history.
   */
  searchHistory: boolean;
  /**
   * Dashboard areas that get the first Tab stops, in this order (see keyboard.ts).
   * Default DEFAULT_TAB_PRIORITY. Every other control follows in page order.
   */
  tabPriority: TabTarget[];
  /**
   * Whether the first-run welcome card was completed or skipped. A fresh install
   * starts false; a config from an earlier version (no field) counts as true, so
   * existing users never see the card. The daemon always sets it.
   */
  onboarded?: boolean;
  /**
   * Ids of user widgets (rice folder `widgets/<id>/`) the user switched off in Settings. A
   * widget not listed here is on. The daemon always sets it (empty when none).
   */
  disabledWidgets?: string[];
  /**
   * Built-in tiles the user switched off (Settings > Layout, or a look: see `looks.ts`). ABSENT means
   * nothing is hidden (the Full look), so existing configs and old exports show no change.
   */
  hiddenTiles?: HideableTile[];
  /**
   * Whether portyx asks GitHub once a day if a new version is out. ABSENT means on. Setting it
   * to false stops the check (no request is made).
   */
  updateCheck?: boolean;
  /** The version whose update notice the user closed (`0.1.1`). The notice returns only for a newer one. */
  dismissedUpdate?: string;
}

/** The whole persisted document. */
export interface PortyxConfig {
  services: ServicePin[];
  shortcuts: Shortcut[];
  settings: Settings;
}

/**
 * The accepted body of `PATCH /api/config`: a shallow-partial settings patch.
 * Nested objects (location, intervals, gateway) merge field-by-field, so a
 * caller can change one field without resending the rest. Services and
 * shortcuts have their own CRUD endpoints and are not patched here.
 */
export type SettingsPatch = Partial<{
  theme: Theme;
  showShortcutLabels: boolean;
  showClockSweep: boolean;
  accentColor: AccentColor | null;
  backupDir: string | null;
  displayName: string;
  background: Partial<BackgroundSettings>;
  wallpapersDir: string | null;
  wallpaper: string | null;
  location: Partial<GeoLocation>;
  intervals: Partial<RefreshIntervals>;
  gateway: Partial<GatewaySettings>;
  overlayOpacity: number;
  searchHistory: boolean;
  tabPriority: TabTarget[];
  onboarded: boolean;
  disabledWidgets: string[];
  hiddenTiles: HideableTile[];
  updateCheck: boolean;
  dismissedUpdate: string;
}>;
