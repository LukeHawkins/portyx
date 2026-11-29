import type { PortyxConfig } from "@shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ModalDialog } from "@web/components/ui/modal-dialog";
import { focusRing } from "@web/components/ui/settings-primitives";
import { patchConfig } from "@web/lib/api";
import { useTabIndex } from "@web/lib/use-tab-index";
import { useUiStore } from "@web/store/ui";
import { Info, Moon, Settings, Sun, X } from "lucide-react";
import { useId, useState } from "react";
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
  const tabIndex = useTabIndex("controls");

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

  const btn = `grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground ${focusRing}`;

  return (
    <>
      <div
        className="glass flex items-center gap-0.5 rounded-full px-1.5 py-1.5 opacity-60 transition-opacity hover:opacity-100 focus-within:opacity-100"
        style={{ animation: "none" }}
      >
        <button
          type="button"
          tabIndex={tabIndex}
          onClick={handleThemeToggle}
          aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
          className={btn}
        >
          {isDark ? (
            <Sun className="size-4" aria-hidden />
          ) : (
            <Moon className="size-4" aria-hidden />
          )}
        </button>
        <button
          type="button"
          tabIndex={tabIndex}
          onClick={() => setAboutOpen(true)}
          aria-label="About portyx"
          className={btn}
        >
          <Info className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          tabIndex={tabIndex}
          onClick={onSettingsOpen}
          aria-label="Open settings"
          className={btn}
        >
          <Settings className="size-4" aria-hidden />
        </button>
      </div>

      {aboutOpen && createPortal(<AboutModal onClose={() => setAboutOpen(false)} />, document.body)}
    </>
  );
}

function AboutModal({ onClose }: { onClose: () => void }) {
  const titleId = useId();

  return (
    <ModalDialog titleId={titleId} onClose={onClose} className="w-full max-w-sm rounded-2xl p-8">
      <div className="flex flex-col gap-7">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className={`absolute right-4 top-4 grid size-7 place-items-center rounded-md text-muted-foreground/60 transition-colors hover:text-foreground ${focusRing}`}
        >
          <X className="size-4" aria-hidden />
        </button>

        <div className="flex flex-col gap-1.5">
          <p
            id={titleId}
            className="font-display text-3xl text-foreground leading-none tracking-tight"
          >
            portyx
          </p>
          <p className="font-medium text-[0.6rem] text-muted-foreground/60 uppercase tracking-[0.22em]">
            v{__APP_VERSION__}
          </p>
        </div>

        <p className="text-foreground/70 text-sm leading-relaxed">
          A local new-tab dashboard for macOS. It shows your shortcuts, the localhost services that
          are running, the weather and what is playing. Your settings and shortcuts are stored on
          your Mac. The AI tools are optional.
        </p>

        <div className="flex items-center justify-between border-t border-border pt-5">
          <span className="text-muted-foreground/50 text-xs">Made by Luke Hawkins</span>
          <a
            href="https://lukehawkins.eu"
            target="_blank"
            rel="noopener noreferrer"
            className={`rounded-md px-2.5 py-1 font-medium text-foreground/70 text-xs transition-colors hover:bg-foreground/[0.06] hover:text-foreground ${focusRing}`}
          >
            lukehawkins.eu ↗
          </a>
        </div>
      </div>
    </ModalDialog>
  );
}
