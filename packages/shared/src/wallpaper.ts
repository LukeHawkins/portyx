/**
 * Wallpaper contract. The daemon owns the source directory (WALLPAPERS_DIR) and
 * serves downscaled, web-optimised copies; the SPA only ever sees filenames and
 * fetches them by name. See ARCHITECTURE.md — the browser has no filesystem access.
 */
export interface WallpaperListResponse {
  /** Available wallpaper filenames (relative to WALLPAPERS_DIR), sorted. */
  wallpapers: string[];
}
