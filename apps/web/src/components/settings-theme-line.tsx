import type { ThemeState } from "@shared";
import { useQuery } from "@tanstack/react-query";
import { focusRing } from "@web/components/ui/settings-primitives";
import { fetchTheme } from "@web/lib/api";
import { useState } from "react";

/** One line for the Background section: is the user theme file active, where it is, any error. */
export function ThemeLine() {
  const theme = useQuery({ queryKey: ["theme"], queryFn: fetchTheme, retry: false });
  if (!theme.data) return null;
  return <ThemeLineView state={theme.data} />;
}

export function ThemeLineView({ state }: { state: ThemeState }) {
  const [showPath, setShowPath] = useState(false);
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
        </button>
      </p>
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
