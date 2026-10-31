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
}

export const DEFAULT_BACKGROUND: BackgroundSettings = {
  mode: "gradient",
  gradient: "midnight",
  color: "#0b0d12",
};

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
