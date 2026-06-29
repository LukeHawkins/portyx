import { useUiStore } from "@web/store/ui";
import { Moon, Sun } from "lucide-react";

/**
 * Dark/light toggle. A deliberately quiet fixed control for now — Phase 8 folds
 * it into the top-centre controls strip. Low-opacity at rest, lifts on hover.
 */
export function ThemeToggle() {
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const isDark = theme === "dark";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      className="glass fixed top-5 right-5 z-20 grid size-10 place-items-center rounded-full text-muted-foreground/70 opacity-60 transition-[opacity,color,transform] hover:text-foreground hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 active:scale-95"
    >
      {isDark ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
    </button>
  );
}
