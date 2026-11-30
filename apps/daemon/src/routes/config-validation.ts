import { DISABLED_WIDGETS_MAX } from "@daemon/services/config-store";
import {
  type AccentColor,
  checkBackgroundPatch,
  FOLDER_PATH_MAX,
  HIDEABLE_TILES,
  type HideableTile,
  isAbsoluteFolderPath,
  isTabPriority,
  type SettingsPatch,
  WIDGET_ID_PATTERN,
} from "@shared";

/**
 * Thrown when a `PATCH /api/config` body is malformed. The route layer turns it
 * into the standard `{ error, code, details? }` shape with a 400.
 */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

/** Longest accepted text for a name, category, label or display name (characters). */
export const TEXT_MAX = 200;

/** Refuse text above `TEXT_MAX`. Returns the value so a call can wrap a check. */
export function assertTextLength(value: string, field: string): string {
  if (value.length > TEXT_MAX) {
    throw new ValidationError(`${field} must be at most ${TEXT_MAX} characters`);
  }
  return value;
}

/** A list of distinct widget ids (at most `DISABLED_WIDGETS_MAX`). */
function validateDisabledWidgets(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > DISABLED_WIDGETS_MAX) {
    throw new ValidationError(
      `disabledWidgets must be a list of at most ${DISABLED_WIDGETS_MAX} widget ids`,
    );
  }
  const seen = new Set<string>();
  for (const id of value) {
    if (typeof id !== "string" || !WIDGET_ID_PATTERN.test(id)) {
      throw new ValidationError(
        "disabledWidgets must hold widget ids: lowercase letters, digits and dashes, starting with a letter",
      );
    }
    if (seen.has(id)) throw new ValidationError("disabledWidgets must not repeat an id");
    seen.add(id);
  }
  return [...value];
}

/** A list of distinct built-in tile ids (see `HIDEABLE_TILES`). An empty list is valid (nothing hidden). */
function validateHiddenTiles(value: unknown): HideableTile[] {
  const known: readonly string[] = HIDEABLE_TILES;
  if (!Array.isArray(value) || value.length > HIDEABLE_TILES.length) {
    throw new ValidationError(
      `hiddenTiles must be a list of at most ${HIDEABLE_TILES.length} tile ids: ${HIDEABLE_TILES.join(", ")}`,
    );
  }
  const seen = new Set<string>();
  for (const id of value) {
    if (typeof id !== "string" || !known.includes(id)) {
      throw new ValidationError(
        `hiddenTiles must hold known tile ids: ${HIDEABLE_TILES.join(", ")}`,
      );
    }
    if (seen.has(id)) throw new ValidationError("hiddenTiles must not repeat an id");
    seen.add(id);
  }
  return [...value] as HideableTile[];
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function assertFiniteNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ValidationError(`${field} must be a finite number`);
  }
  return value;
}

function validateLocation(value: unknown): SettingsPatch["location"] {
  if (!isObject(value)) throw new ValidationError("location must be an object");
  const out: NonNullable<SettingsPatch["location"]> = {};
  for (const key of Object.keys(value)) {
    if (key === "lat") {
      const lat = assertFiniteNumber(value.lat, "location.lat");
      if (lat < -90 || lat > 90) throw new ValidationError("location.lat must be in [-90, 90]");
      out.lat = lat;
    } else if (key === "lon") {
      const lon = assertFiniteNumber(value.lon, "location.lon");
      if (lon < -180 || lon > 180) throw new ValidationError("location.lon must be in [-180, 180]");
      out.lon = lon;
    } else if (key === "label") {
      // An empty label means no location chosen yet (the fresh-install default).
      if (typeof value.label !== "string") {
        throw new ValidationError("location.label must be a string");
      }
      out.label = value.label.trim() === "" ? "" : assertTextLength(value.label, "location.label");
    } else if (key === "auto") {
      if (typeof value.auto !== "boolean") {
        throw new ValidationError("location.auto must be a boolean");
      }
      out.auto = value.auto;
    } else {
      throw new ValidationError(`unknown location field: ${key}`);
    }
  }
  // Coordinates set by hand are a manual location: only an explicit `auto: true` keeps the
  // IP lookup in charge, so a PATCH of lat/lon alone never gets overwritten by detection.
  if ((out.lat !== undefined || out.lon !== undefined) && out.auto === undefined) out.auto = false;
  return out;
}

/** The route-layer form of the shared background check: failures become `ValidationError`. */
export function validateBackground(value: unknown): SettingsPatch["background"] {
  const result = checkBackgroundPatch(value);
  if (!result.ok) throw new ValidationError(result.message);
  return result.value;
}

/** A settings folder is untrusted input: null, or a path that passes the shared rule. */
function validateFolderDir(value: unknown, field: string): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || !isAbsoluteFolderPath(value)) {
    throw new ValidationError(
      `${field} must be null or an absolute path of 1 to ${FOLDER_PATH_MAX} characters with no NUL byte and no ".." segment`,
    );
  }
  return value;
}

/**
 * Allowed range per interval (ms). A hard floor of 1s keeps a hostile/typo'd
 * PATCH from making the daemon scan many times a second forever; the per-key
 * ceiling keeps a "refresh" interval from drifting so long it's effectively off
 * (and bounds the gap a fresh GET can be stale by). Weather is allowed to run
 * much slower than the hot loops.
 */
export const INTERVAL_BOUNDS: Record<
  "services" | "nowPlaying" | "weather",
  { min: number; max: number }
> = {
  services: { min: 1_000, max: 300_000 }, // 1s … 5min
  nowPlaying: { min: 1_000, max: 300_000 }, // 1s … 5min
  weather: { min: 60_000, max: 21_600_000 }, // 1min … 6h
};

function validateIntervals(value: unknown): SettingsPatch["intervals"] {
  if (!isObject(value)) throw new ValidationError("intervals must be an object");
  const out: NonNullable<SettingsPatch["intervals"]> = {};
  for (const key of Object.keys(value)) {
    if (key !== "services" && key !== "nowPlaying" && key !== "weather") {
      throw new ValidationError(`unknown intervals field: ${key}`);
    }
    const ms = assertFiniteNumber(value[key], `intervals.${key}`);
    const { min, max } = INTERVAL_BOUNDS[key];
    if (ms < min || ms > max) {
      throw new ValidationError(`intervals.${key} must be between ${min}ms and ${max}ms`);
    }
    out[key] = ms;
  }
  return out;
}

function validateGateway(value: unknown): SettingsPatch["gateway"] {
  if (!isObject(value)) throw new ValidationError("gateway must be an object");
  const out: NonNullable<SettingsPatch["gateway"]> = {};
  for (const key of Object.keys(value)) {
    if (key !== "baseUrl") throw new ValidationError(`unknown gateway field: ${key}`);
    if (typeof value.baseUrl !== "string") {
      throw new ValidationError("gateway.baseUrl must be a string");
    }
    // Empty string = use the same-origin proxy (Vite in dev, daemon in prod).
    if (value.baseUrl !== "") {
      let url: URL;
      try {
        url = new URL(value.baseUrl);
      } catch {
        throw new ValidationError("gateway.baseUrl must be a valid URL or empty string");
      }
      // Only http(s) — `new URL()` happily parses `file:`/`javascript:`, and the SPA
      // uses this as a fetch base (mirrors the shortcut-launch scheme check).
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new ValidationError("gateway.baseUrl must be an http or https URL");
      }
    }
    out.baseUrl = value.baseUrl;
  }
  return out;
}

const MAX_COLOR_LENGTH = 64;

/**
 * Hex, or a colour function with plain numeric arguments only. The argument charset
 * has no `(`, quote or `:`, so `url()`, `var()`, `calc()` and nested functions fail.
 */
const CSS_COLOR =
  /^(#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(?:rgba?|hsla?|oklch)\([0-9a-z.,%/\s+-]*\))$/i;

function validateColorString(value: unknown, field: string): string {
  if (typeof value !== "string" || value === "" || value.length > MAX_COLOR_LENGTH) {
    throw new ValidationError(
      `${field} must be a non-empty string of at most ${MAX_COLOR_LENGTH} characters`,
    );
  }
  if (!CSS_COLOR.test(value)) {
    throw new ValidationError(
      `${field} must be a CSS colour: hex, rgb(), rgba(), hsl(), hsla() or oklch()`,
    );
  }
  return value;
}

export function validateAccentColor(value: unknown): AccentColor | null {
  if (value === null) return null;
  if (!isObject(value)) throw new ValidationError("accentColor must be an object or null");
  for (const key of Object.keys(value)) {
    if (key !== "accent" && key !== "fg") {
      throw new ValidationError(`unknown accentColor field: ${key}`);
    }
  }
  return {
    accent: validateColorString(value.accent, "accentColor.accent"),
    fg: validateColorString(value.fg, "accentColor.fg"),
  };
}

function validateBoolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") throw new ValidationError(`${field} must be a boolean`);
  return value;
}

/**
 * Validate an untrusted `PATCH /api/config` body into a typed `SettingsPatch`.
 * Strict: unknown keys and wrong types are rejected rather than silently
 * dropped, so a typo'd field surfaces as a 400 instead of a no-op.
 */
export function validateSettingsPatch(body: unknown): SettingsPatch {
  if (!isObject(body)) throw new ValidationError("body must be a JSON object");

  const patch: SettingsPatch = {};
  for (const key of Object.keys(body)) {
    switch (key) {
      case "theme":
        if (body.theme !== "dark" && body.theme !== "light") {
          throw new ValidationError("theme must be 'dark' or 'light'");
        }
        patch.theme = body.theme;
        break;
      case "showShortcutLabels":
        patch.showShortcutLabels = validateBoolean(body.showShortcutLabels, "showShortcutLabels");
        break;
      case "showClockSweep":
        patch.showClockSweep = validateBoolean(body.showClockSweep, "showClockSweep");
        break;
      case "accentColor":
        patch.accentColor = validateAccentColor(body.accentColor);
        break;
      case "backupDir":
        patch.backupDir = validateFolderDir(body.backupDir, "backupDir");
        break;
      case "displayName":
        if (typeof body.displayName !== "string") {
          throw new ValidationError("displayName must be a string");
        }
        patch.displayName = assertTextLength(body.displayName, "displayName");
        break;
      case "wallpaper":
        if (body.wallpaper !== null && typeof body.wallpaper !== "string") {
          throw new ValidationError("wallpaper must be a string or null");
        }
        patch.wallpaper = body.wallpaper;
        break;
      case "background":
        patch.background = validateBackground(body.background);
        break;
      case "wallpapersDir":
        patch.wallpapersDir = validateFolderDir(body.wallpapersDir, "wallpapersDir");
        break;
      case "location":
        patch.location = validateLocation(body.location);
        break;
      case "intervals":
        patch.intervals = validateIntervals(body.intervals);
        break;
      case "gateway":
        patch.gateway = validateGateway(body.gateway);
        break;
      case "overlayOpacity": {
        const op = assertFiniteNumber(body.overlayOpacity, "overlayOpacity");
        if (op < 0 || op > 2) {
          throw new ValidationError("overlayOpacity must be between 0 and 2");
        }
        patch.overlayOpacity = op;
        break;
      }
      case "onboarded":
        patch.onboarded = validateBoolean(body.onboarded, "onboarded");
        break;
      case "searchHistory":
        if (typeof body.searchHistory !== "boolean") {
          throw new ValidationError("searchHistory must be a boolean");
        }
        patch.searchHistory = body.searchHistory;
        break;
      case "tabPriority":
        if (!isTabPriority(body.tabPriority)) {
          throw new ValidationError("tabPriority must be a list of distinct, known Tab targets");
        }
        patch.tabPriority = [...body.tabPriority];
        break;
      case "disabledWidgets":
        patch.disabledWidgets = validateDisabledWidgets(body.disabledWidgets);
        break;
      case "hiddenTiles":
        patch.hiddenTiles = validateHiddenTiles(body.hiddenTiles);
        break;
      case "updateCheck":
        patch.updateCheck = validateBoolean(body.updateCheck, "updateCheck");
        break;
      case "dismissedUpdate":
        if (
          typeof body.dismissedUpdate !== "string" ||
          !/^[0-9A-Za-z.+-]{1,40}$/.test(body.dismissedUpdate)
        ) {
          throw new ValidationError("dismissedUpdate must be a version such as 0.1.1");
        }
        patch.dismissedUpdate = body.dismissedUpdate;
        break;
      default:
        throw new ValidationError(`unknown settings field: ${key}`);
    }
  }
  return patch;
}
