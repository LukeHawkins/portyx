import { isAbsolute } from "node:path";
import { type AccentColor, GRADIENT_PRESETS, type SettingsPatch } from "@shared";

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
      if (typeof value.label !== "string" || value.label.trim() === "") {
        throw new ValidationError("location.label must be a non-empty string");
      }
      out.label = value.label;
    } else if (key === "auto") {
      if (typeof value.auto !== "boolean") {
        throw new ValidationError("location.auto must be a boolean");
      }
      out.auto = value.auto;
    } else {
      throw new ValidationError(`unknown location field: ${key}`);
    }
  }
  return out;
}

const BACKGROUND_MODES = ["gradient", "color", "image"] as const;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const MAX_DIR_LENGTH = 1024;

export function validateBackground(value: unknown): SettingsPatch["background"] {
  if (!isObject(value)) throw new ValidationError("background must be an object");
  const out: NonNullable<SettingsPatch["background"]> = {};
  for (const key of Object.keys(value)) {
    if (key === "mode") {
      const mode = BACKGROUND_MODES.find((m) => m === value.mode);
      if (!mode)
        throw new ValidationError("background.mode must be 'gradient', 'color' or 'image'");
      out.mode = mode;
    } else if (key === "gradient") {
      const gradient = GRADIENT_PRESETS.find((g) => g === value.gradient);
      if (!gradient) {
        throw new ValidationError(
          `background.gradient must be one of: ${GRADIENT_PRESETS.join(", ")}`,
        );
      }
      out.gradient = gradient;
    } else if (key === "color") {
      if (typeof value.color !== "string" || !HEX_COLOR.test(value.color)) {
        throw new ValidationError("background.color must be a #rrggbb hex colour");
      }
      out.color = value.color;
    } else {
      throw new ValidationError(`unknown background field: ${key}`);
    }
  }
  return out;
}

/** The wallpapers folder is untrusted input: null, or an absolute path with no NUL byte. */
function validateWallpapersDir(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string")
    throw new ValidationError("wallpapersDir must be a string or null");
  if (value.length < 1 || value.length > MAX_DIR_LENGTH) {
    throw new ValidationError(`wallpapersDir must be 1 to ${MAX_DIR_LENGTH} characters`);
  }
  if (value.includes("\0")) throw new ValidationError("wallpapersDir must not contain a NUL byte");
  if (!value.startsWith("/")) throw new ValidationError("wallpapersDir must be an absolute path");
  return value;
}

/**
 * Allowed range per interval (ms). A hard floor of 1s keeps a hostile/typo'd
 * PATCH from making the daemon scan many times a second forever; the per-key
 * ceiling keeps a "refresh" interval from drifting so long it's effectively off
 * (and bounds the gap a fresh GET can be stale by). Weather is allowed to run
 * much slower than the hot loops.
 */
const INTERVAL_BOUNDS: Record<"services" | "nowPlaying" | "weather", { min: number; max: number }> =
  {
    services: { min: 1_000, max: 300_000 }, // 1s … 5min
    nowPlaying: { min: 1_000, max: 300_000 }, // 1s … 5min
    weather: { min: 1_000, max: 21_600_000 }, // 1s … 6h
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
const MAX_BACKUP_DIR_LENGTH = 1024;

function validateColorString(value: unknown, field: string): string {
  if (typeof value !== "string" || value === "" || value.length > MAX_COLOR_LENGTH) {
    throw new ValidationError(
      `${field} must be a non-empty string of at most ${MAX_COLOR_LENGTH} characters`,
    );
  }
  return value;
}

function validateAccentColor(value: unknown): AccentColor | null {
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

/** A backup folder is an absolute path: no NUL byte, bounded length. `null` = use env / off. */
function validateBackupDir(value: unknown): string | null {
  if (value === null) return null;
  if (
    typeof value !== "string" ||
    value === "" ||
    value.length > MAX_BACKUP_DIR_LENGTH ||
    value.includes("\0") ||
    !isAbsolute(value) ||
    value.split(/[\\/]/).includes("..")
  ) {
    throw new ValidationError(
      `backupDir must be null or an absolute path of at most ${MAX_BACKUP_DIR_LENGTH} characters with no NUL byte and no ".." segment`,
    );
  }
  return value;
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
        patch.backupDir = validateBackupDir(body.backupDir);
        break;
      case "displayName":
        if (typeof body.displayName !== "string") {
          throw new ValidationError("displayName must be a string");
        }
        patch.displayName = body.displayName;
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
        patch.wallpapersDir = validateWallpapersDir(body.wallpapersDir);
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
      case "searchHistory":
        if (typeof body.searchHistory !== "boolean") {
          throw new ValidationError("searchHistory must be a boolean");
        }
        patch.searchHistory = body.searchHistory;
        break;
      default:
        throw new ValidationError(`unknown settings field: ${key}`);
    }
  }
  return patch;
}
