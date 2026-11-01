import type { ThemeState } from "@shared";
import { useQuery } from "@tanstack/react-query";
import { fetchTheme } from "@web/lib/api";

/** One line for the Background section: is the user theme file active, where it is, any error. */
export function ThemeLine() {
  const theme = useQuery({ queryKey: ["theme"], queryFn: fetchTheme, retry: false });
  if (!theme.data) return null;
  return <ThemeLineView state={theme.data} />;
}

export function ThemeLineView({ state }: { state: ThemeState }) {
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="text-muted-foreground">
        Custom theme: {state.exists ? "active" : "none"}
        {" · "}
        <span className="break-all font-mono text-xs">{state.path}</span>
      </p>
      {state.error && (
        <p role="alert" className="text-destructive">
          {state.error}
        </p>
      )}
    </div>
  );
}
