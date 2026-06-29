import { useUiStore } from "@web/store/ui";
import { useEffect } from "react";

/**
 * Sync the active theme onto <html>: `.light` when light, no class for dark (the
 * identity/default). Mirrors the no-flash bootstrap script in index.html.
 */
export function useApplyTheme(): void {
  const theme = useUiStore((s) => s.theme);
  useEffect(() => {
    document.documentElement.classList.toggle("light", theme === "light");
  }, [theme]);
}
