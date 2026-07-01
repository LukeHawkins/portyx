import type { PortyxConfig } from "@shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { patchConfig } from "@web/lib/api";
import { useUiStore } from "@web/store/ui";
import { Info, Moon, Settings, Sun, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Top-centre glass pill with the theme toggle, an about button, and a settings
 * icon. Theme changes persist to the daemon config so they propagate over SSE to
 * every open tab (DESIGN.md §6).
 */
export function ControlsStrip({ onSettingsOpen }: { onSettingsOpen: () => void }) {
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const queryClient = useQueryClient();
  const isDark = theme === "dark";
  const [aboutOpen, setAboutOpen] = useState(false);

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
    <>
      <div
        className="glass flex items-center gap-0.5 rounded-full px-1.5 py-1.5 opacity-60 transition-opacity hover:opacity-100 focus-within:opacity-100"
        style={{ animation: "none" }}
      >
        <button
          type="button"
          tabIndex={-1}
          onClick={handleThemeToggle}
          aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
          className={btn}
        >
          {isDark ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setAboutOpen(true)}
          aria-label="About Portyx"
          className={btn}
        >
          <Info className="size-4" aria-hidden />
        </button>
        <button type="button" tabIndex={-1} onClick={onSettingsOpen} aria-label="Open settings" className={btn}>
          <Settings className="size-4" aria-hidden />
        </button>
      </div>

      {aboutOpen && createPortal(<AboutModal onClose={() => setAboutOpen(false)} />, document.body)}
    </>
  );
}

function AboutModal({ onClose }: { onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    panelRef.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: backdrop click closes modal
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ background: "oklch(0.05 0.01 265 / 0.65)" }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onClose()}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="About Portyx"
        className="glass relative flex w-full max-w-sm flex-col gap-7 rounded-2xl p-8 outline-none"
        style={{ animation: "tile-enter 220ms cubic-bezier(0.16,1,0.3,1) both" }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 grid size-7 place-items-center rounded-md text-muted-foreground/60 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <X className="size-4" aria-hidden />
        </button>

        <div className="flex flex-col gap-1.5">
          <p className="font-display text-3xl text-foreground leading-none tracking-tight">
            Portyx
          </p>
          <p className="font-medium text-[0.6rem] text-muted-foreground/60 uppercase tracking-[0.22em]">
            v{__APP_VERSION__}
          </p>
        </div>

        <p className="text-foreground/70 text-sm leading-relaxed">
          A bespoke browser new-tab dashboard for macOS. Live localhost monitoring,
          custom shortcuts, native Now Playing, weather, and a local LLM gateway.
          Built to feel like it belongs on the machine.
        </p>

        <div className="flex items-center justify-between border-t border-border pt-5">
          <span className="text-muted-foreground/50 text-xs">Made by Luke Hawkins</span>
          <a
            href="https://lukehawkins.eu"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md px-2.5 py-1 font-medium text-foreground/70 text-xs transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            lukehawkins.eu ↗
          </a>
        </div>
      </div>
    </div>
  );
}
