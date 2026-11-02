/**
 * Background and wallpaper contract. portyx ships NO wallpaper images. The
 * default background is a gradient preset. The user can pick a solid colour,
 * another gradient, or a folder of their own images (`settings.wallpapersDir`).
 * The daemon owns that folder and serves downscaled, web-optimised copies; the
 * SPA only ever sees filenames and fetches them by name. See ARCHITECTURE.md:
 * the browser has no filesystem access.
 */

export type BackgroundMode = "gradient" | "color" | "image";

/** Gradient preset ids. The web app owns the CSS for each id; the daemon only validates the id. */
export const GRADIENT_PRESETS = ["midnight", "dusk", "aurora", "ember", "slate", "mist"] as const;
export type GradientPreset = (typeof GRADIENT_PRESETS)[number];

export interface BackgroundSettings {
  mode: BackgroundMode;
  /** Used when mode is "gradient". "midnight" is the original near-black cool gradient. */
  gradient: GradientPreset;
  /** Used when mode is "color": a "#rrggbb" hex colour. */
  color: string;
  /**
   * The gradient to use in the LIGHT theme instead of `gradient` (owner, 2026-11-03:
   * "midnight in dark, mist in light"). A fresh install sets "mist"; picking a gradient
   * in Settings sets it to null (one gradient in both themes). Absent or null: the
   * light theme uses `gradient`, so a gradient the user picked is never changed.
   */
  lightGradient?: GradientPreset | null;
}

/** A fresh install's light-theme pairing for the default `midnight` gradient. */
export const DEFAULT_LIGHT_GRADIENT: GradientPreset = "mist";

export const DEFAULT_BACKGROUND: BackgroundSettings = {
  mode: "gradient",
  gradient: "midnight",
  color: "#0b0d12",
};

const BACKGROUND_MODES: readonly BackgroundMode[] = ["gradient", "color", "image"];
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/** Outcome of `checkBackgroundPatch`: the typed fields, or the first problem found. */
export type BackgroundCheck =
  | { ok: true; value: Partial<BackgroundSettings> }
  | { ok: false; message: string };

/**
 * Pure check of an untrusted background patch. Strict: unknown keys and wrong
 * types fail rather than being dropped. Shared so the daemon's config store
 * (service layer) and the PATCH validator (route layer) use one rule.
 */
export function checkBackgroundPatch(value: unknown): BackgroundCheck {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, message: "background must be an object" };
  }
  const input = value as Record<string, unknown>;
  const out: Partial<BackgroundSettings> = {};
  for (const key of Object.keys(input)) {
    if (key === "mode") {
      const mode = BACKGROUND_MODES.find((m) => m === input.mode);
      if (!mode) {
        return { ok: false, message: "background.mode must be 'gradient', 'color' or 'image'" };
      }
      out.mode = mode;
    } else if (key === "gradient") {
      const gradient = GRADIENT_PRESETS.find((g) => g === input.gradient);
      if (!gradient) {
        return {
          ok: false,
          message: `background.gradient must be one of: ${GRADIENT_PRESETS.join(", ")}`,
        };
      }
      out.gradient = gradient;
    } else if (key === "color") {
      if (typeof input.color !== "string" || !HEX_COLOR.test(input.color)) {
        return { ok: false, message: "background.color must be a #rrggbb hex colour" };
      }
      out.color = input.color;
    } else if (key === "lightGradient") {
      if (input.lightGradient === null) {
        out.lightGradient = null;
      } else {
        const light = GRADIENT_PRESETS.find((g) => g === input.lightGradient);
        if (!light) {
          return {
            ok: false,
            message: `background.lightGradient must be null or one of: ${GRADIENT_PRESETS.join(", ")}`,
          };
        }
        out.lightGradient = light;
      }
    } else {
      return { ok: false, message: `unknown background field: ${key}` };
    }
  }
  return { ok: true, value: out };
}

/** Why the wallpapers folder cannot be listed. */
export type WallpaperDirError = "not_found" | "not_a_directory" | "unreadable";

/** `GET /api/wallpapers`. */
export interface WallpaperListResponse {
  /** The effective folder (settings.wallpapersDir, else env WALLPAPERS_DIR), or null when none is set. */
  dir: string | null;
  /** Image filenames in `dir`, sorted. Empty when `dir` is null or has an error. */
  wallpapers: string[];
  /** Set when `dir` is set but cannot be listed; otherwise null. */
  error: WallpaperDirError | null;
}

/**
 * `POST /api/system/choose-folder`: the daemon shows the native macOS folder
 * dialog and returns the chosen absolute path, or null when the user cancels.
 */
export interface ChooseFolderResponse {
  path: string | null;
}
