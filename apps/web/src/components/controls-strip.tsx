import type { PortyxConfig } from "@shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { patchConfig } from "@web/lib/api";
import { useUiStore } from "@web/store/ui";
import { Moon, Settings, Sun } from "lucide-react";

/**
 * The top-centre controls strip (Phase 8): a small glass pill with the theme
 * toggle and a settings icon. Replaces the Phase 3 temporary fixed top-right
 * ThemeToggle. Theme changes are persisted to the daemon config so they propagate
 * over SSE to every open tab (DESIGN.md §6).
 */
export function ControlsStrip({ onSettingsOpen }: { onSettingsOpen: () => void }) {
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const queryClient = useQueryClient();
  const isDark = theme === "dark";

  const themeMutation = useMutation({
    mutationFn: patchConfig,
    onSuccess: (config) => {
      queryClient.setQueryData<PortyxConfig>(["config"], config);
    },
  });

  function handleThemeToggle() {
    const next = isDark ? "light" : "dark";
    toggleTheme();
    themeMutation.mutate({ theme: next });
  }

  const btn =
    "grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50";

  return (
    <div
      className="glass fixed top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-full px-1.5 py-1.5 opacity-70 transition-opacity hover:opacity-100 focus-within:opacity-100"
      style={{ animation: "none" }}
    >
      <button
        type="button"
        onClick={handleThemeToggle}
        aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
        className={btn}
      >
        {isDark ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
      </button>
      <button type="button" onClick={onSettingsOpen} aria-label="Open settings" className={btn}>
        <Settings className="size-4" aria-hidden />
      </button>
    </div>
  );
}
