import type { ThemeState } from "@shared";

export const USER_THEME_LINK_ID = "portyx-user-theme";

/**
 * Point the user theme `<link>` at the current theme file. `index.html` ships the link
 * (no version) so the first paint has the theme. A new `version` changes the `href`, which
 * makes the browser fetch the new CSS and swap it with no reload. No file: remove the link.
 * A re-added link goes last in `<head>`, so it still wins over the app CSS.
 */
export function applyUserTheme(state: ThemeState): void {
  const existing = document.getElementById(USER_THEME_LINK_ID) as HTMLLinkElement | null;
  if (!state.exists || !state.version) {
    existing?.remove();
    return;
  }
  const href = `/api/theme.css?v=${encodeURIComponent(state.version)}`;
  if (existing) {
    if (existing.getAttribute("href") !== href) existing.setAttribute("href", href);
    return;
  }
  const link = document.createElement("link");
  link.id = USER_THEME_LINK_ID;
  link.rel = "stylesheet";
  link.setAttribute("href", href);
  document.head.appendChild(link);
}
