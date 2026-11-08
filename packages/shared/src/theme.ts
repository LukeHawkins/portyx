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
  /**
   * True when an imported or restored theme waits for the user (THEME_INCOMING_FILE). It is not
   * active. `POST /api/theme/incoming/accept` makes it the theme (the current one is kept as a
   * copy); `POST /api/theme/incoming/discard` deletes it.
   */
  incoming?: boolean;
}

/** The held theme from an import or restore, in the rice folder, until the user accepts it. */
export const THEME_INCOMING_FILE = "theme.incoming.css";
