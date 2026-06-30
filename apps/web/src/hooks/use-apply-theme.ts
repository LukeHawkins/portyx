import { useUiStore } from "@web/store/ui";
import { useEffect } from "react";

/**
 * Sync the active theme onto <html>: `.light` when light, no class for dark (the
 * identity/default). Mirrors the no-flash bootstrap script in index.html.
 * Also applies any user-selected accent colour override to the CSS custom properties.
 */
export function useApplyTheme(): void {
  const theme = useUiStore((s) => s.theme);
  const accentColor = useUiStore((s) => s.accentColor);

  useEffect(() => {
    document.documentElement.classList.toggle("light", theme === "light");
  }, [theme]);

  useEffect(() => {
    const el = document.documentElement;
    if (accentColor) {
      el.style.setProperty("--accent", accentColor.accent);
      el.style.setProperty("--accent-foreground", accentColor.fg);
    } else {
      el.style.removeProperty("--accent");
      el.style.removeProperty("--accent-foreground");
    }
  }, [accentColor]);
}
