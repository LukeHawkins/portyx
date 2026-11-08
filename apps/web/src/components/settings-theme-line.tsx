import type { ThemeState } from "@shared";
import { useQuery } from "@tanstack/react-query";
import { IncomingThemePrompt } from "@web/components/incoming-theme";
import { focusRing } from "@web/components/ui/settings-primitives";
import { fetchTheme, revealThemeFolder } from "@web/lib/api";
import { useState } from "react";

/** One line for the Background section: is the user theme file active, where it is, any error. */
export function ThemeLine() {
  const theme = useQuery({ queryKey: ["theme"], queryFn: fetchTheme, retry: false });
  if (!theme.data) return null;
  return (
    <>
      <ThemeLineView state={theme.data} />
      <IncomingThemePrompt />
    </>
  );
}

export function ThemeLineView({ state }: { state: ThemeState }) {
  const [showPath, setShowPath] = useState(false);
  const [revealError, setRevealError] = useState<string | null>(null);
  const reveal = () => {
    setRevealError(null);
    revealThemeFolder().catch((e: unknown) =>
      setRevealError(e instanceof Error ? e.message : "Could not open the folder"),
    );
  };
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="text-muted-foreground">
        {state.exists
          ? "Custom theme: active. portyx uses your theme.css."
          : "Custom theme: none. Add a theme.css to restyle portyx."}{" "}
        <button
          type="button"
          aria-expanded={showPath}
          onClick={() => setShowPath((v) => !v)}
          className={`rounded text-muted-foreground/70 text-xs underline underline-offset-2 hover:text-foreground ${focusRing}`}
        >
          {showPath ? "Hide file location" : "Show file location"}
        </button>{" "}
        <button
          type="button"
          onClick={reveal}
          className={`cursor-pointer rounded text-muted-foreground/70 text-xs underline underline-offset-2 hover:text-foreground ${focusRing}`}
        >
          Open folder
        </button>
      </p>
      {revealError && (
        <p role="alert" className="text-destructive">
          {revealError}
        </p>
      )}
      {showPath && (
        <p className="break-all font-mono text-muted-foreground text-xs">{state.path}</p>
      )}
      {state.error && (
        <p role="alert" className="text-destructive">
          {state.error}
        </p>
      )}
    </div>
  );
}
