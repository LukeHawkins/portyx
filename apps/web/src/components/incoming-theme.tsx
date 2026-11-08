import type { RestoreResponse, ThemeState } from "@shared";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { focusRing, primaryBtnCls } from "@web/components/ui/settings-primitives";
import { acceptIncomingTheme, discardIncomingTheme, fetchTheme } from "@web/lib/api";

/** The question the user answers when an import or restore brought a theme.css. */
export const THEME_INCOMING_QUESTION = "A theme came with this setup. Use it?";

const secondaryBtnCls = `rounded-lg border border-border bg-foreground/[0.04] px-3 py-1.5 text-foreground text-sm transition-colors hover:bg-foreground/[0.08] ${focusRing} aria-disabled:cursor-wait aria-disabled:opacity-40`;

/**
 * Call this when an import or restore answer came in. A held theme shows at once (the answer's
 * `themeIncoming`), then `GET /api/theme` confirms it. The cache of `ThemeState` stays the one
 * source: the prompt below reads only that.
 */
export function noteThemeIncoming(queryClient: QueryClient, response: RestoreResponse): void {
  if (!response.themeIncoming) return;
  queryClient.setQueryData<ThemeState>(["theme"], (prev) =>
    prev ? { ...prev, incoming: true } : prev,
  );
  void queryClient.invalidateQueries({ queryKey: ["theme"] });
}

/**
 * "A theme came with this setup. Use it?" with Use and Discard. It shows only while the daemon
 * holds an incoming theme (`ThemeState.incoming`), and renders nothing otherwise. The held theme
 * is not active: a theme could hide parts of the page, so the user decides.
 */
export function IncomingThemePrompt({ onDone }: { onDone?: () => void }) {
  const queryClient = useQueryClient();
  const theme = useQuery({ queryKey: ["theme"], queryFn: fetchTheme, retry: false });
  const settle = () => {
    queryClient.setQueryData<ThemeState>(["theme"], (prev) =>
      prev ? { ...prev, incoming: false } : prev,
    );
    void queryClient.invalidateQueries({ queryKey: ["theme"] });
    onDone?.();
  };
  const accept = useMutation({ mutationFn: acceptIncomingTheme, onSuccess: settle });
  const discard = useMutation({ mutationFn: discardIncomingTheme, onSuccess: settle });
  if (!theme.data?.incoming) return null;

  const busy = accept.isPending || discard.isPending;
  // The error of the last action only: a new click clears the one before.
  const failure = accept.error ?? discard.error;
  return (
    <section aria-label="Incoming theme" className="flex flex-col items-start gap-2">
      <p className="text-foreground text-sm">{THEME_INCOMING_QUESTION}</p>
      <p className="text-muted-foreground text-xs">
        It is not active yet. If you use it, your current theme is kept as a copy.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            if (busy) return;
            discard.reset();
            accept.mutate();
          }}
          aria-disabled={busy}
          className={primaryBtnCls}
        >
          {accept.isPending ? "Using…" : "Use"}
        </button>
        <button
          type="button"
          onClick={() => {
            if (busy) return;
            accept.reset();
            discard.mutate();
          }}
          aria-disabled={busy}
          className={secondaryBtnCls}
        >
          {discard.isPending ? "Discarding…" : "Discard"}
        </button>
      </div>
      {failure && (
        <p role="alert" className="text-destructive text-sm">
          {failure instanceof Error ? failure.message : "The theme could not be changed."}
        </p>
      )}
    </section>
  );
}
