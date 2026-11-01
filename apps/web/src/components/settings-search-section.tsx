import type { PortyxConfig } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { focusRing, SectionLabel } from "@web/components/ui/settings-primitives";
import { ToggleRow } from "@web/components/ui/toggle-row";
import { fetchConfig, patchConfig } from "@web/lib/api";
import { clearHistory } from "@web/lib/history";
import { useState } from "react";

const buttonCls = `rounded-lg border border-border bg-foreground/[0.04] px-3 py-1.5 font-medium text-foreground text-sm transition-colors hover:bg-foreground/[0.08] ${focusRing} aria-disabled:cursor-wait aria-disabled:opacity-40`;

/**
 * Search history: an on/off toggle (`settings.searchHistory`, saved through PATCH,
 * confirmed before it turns off because the daemon then deletes the history) and a
 * clear button while it is on.
 */
export function SettingsSearchSection() {
  const queryClient = useQueryClient();
  const config = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  const enabled = config.data?.settings.searchHistory === true;
  const [confirming, setConfirming] = useState(false);

  const save = useMutation({
    mutationFn: (next: boolean) => patchConfig({ searchHistory: next }),
    onSuccess: (newConfig) => {
      queryClient.setQueryData<PortyxConfig>(["config"], newConfig);
      setConfirming(false);
      if (newConfig.settings.searchHistory) {
        queryClient.invalidateQueries({ queryKey: ["history"] });
      } else {
        queryClient.removeQueries({ queryKey: ["history"] });
      }
    },
  });

  const clear = useMutation({
    mutationFn: clearHistory,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["history"] }),
  });

  function onToggle() {
    if (enabled) setConfirming(true);
    else save.mutate(true);
  }

  return (
    <div>
      <SectionLabel>Search</SectionLabel>
      <ToggleRow label="Remember what I open and search" checked={enabled} onToggle={onToggle} />
      {confirming ? (
        <div className="mt-2 flex items-center justify-between gap-3 px-1">
          <p className="text-foreground/80 text-sm">
            Turning this off deletes what portyx remembered.
          </p>
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={() => setConfirming(false)} className={buttonCls}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                if (save.isPending) return;
                save.mutate(false);
              }}
              aria-disabled={save.isPending}
              className={buttonCls}
            >
              Turn off
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-1.5 px-1 text-[0.65rem] text-muted-foreground/50">
          {enabled
            ? "Portyx remembers what you open and search here, on this Mac only. It never reads your browser history."
            : "Portyx is not remembering what you open or search."}
        </p>
      )}
      {enabled && !confirming && (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={() => {
              if (clear.isPending) return;
              clear.mutate();
            }}
            aria-disabled={clear.isPending}
            className={buttonCls}
          >
            {clear.isPending ? "Clearing…" : "Clear search history"}
          </button>
        </div>
      )}
      {(clear.isError || save.isError) && (
        <p className="mt-2 text-destructive text-sm">
          Could not update search history. Check the daemon.
        </p>
      )}
    </div>
  );
}
