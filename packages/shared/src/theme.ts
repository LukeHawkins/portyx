/**
 * User theme override contract. A plain CSS file in the user's customisation
 * ("rice") folder overrides the design tokens (for example `--accent`,
 * `--glass-fill`). The daemon serves it at `GET /api/theme.css` and pushes a
 * `theme` SSE event when the file changes, so a hand edit or an AI edit shows
 * at once. The rice folder is `PORTYX_RICE_DIR`, default `~/.config/portyx/`.
 */

/** File name inside the rice folder. */
export const THEME_FILE = "theme.css";

/** Larger files are refused (served empty, with an error in ThemeState). */
export const THEME_MAX_BYTES = 256 * 1024;

/** `GET /api/theme`, and the payload of the `theme` SSE event. */
export interface ThemeState {
  /** Absolute path of the theme file, so the UI can tell the user where to edit. */
  path: string;
  /** True when the file exists and was loaded. */
  exists: boolean;
  /** Changes whenever the served CSS changes (a content hash); null when there is no file. */
  version: string | null;
  /** Why the file was not loaded (too large, unreadable), or null. */
  error: string | null;
}
