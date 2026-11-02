import { useUiStore } from "@web/store/ui";
import { useEffect } from "react";

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNC = /^(?:rgba?|hsla?|oklch)\(\s*[-+0-9a-z.%\s,/]*\)$/i;

/** Is this a plain CSS colour (hex, rgb(), hsl(), oklch())? Rejects `url()` and anything else. */
export function isCssColor(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const v = value.trim();
  return v.length <= 100 && (HEX.test(v) || FUNC.test(v));
}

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
    if (accentColor && isCssColor(accentColor.accent) && isCssColor(accentColor.fg)) {
      el.style.setProperty("--accent", accentColor.accent);
      el.style.setProperty("--accent-foreground", accentColor.fg);
    } else {
      el.style.removeProperty("--accent");
      el.style.removeProperty("--accent-foreground");
    }
  }, [accentColor]);
}
