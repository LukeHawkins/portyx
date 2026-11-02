import type { HealthWarning } from "@shared";
import { useQuery } from "@tanstack/react-query";
import { focusRing } from "@web/components/ui/settings-primitives";
import { fetchHealth } from "@web/lib/api";
import { X } from "lucide-react";
import { useState } from "react";

/** The user-facing sentence for one warning. The daemon text is the fallback. */
export function warningText(warning: HealthWarning): string {
  if (warning.code === "config_recovered") {
    const kept = warning.file ? ` The damaged file was kept as ${warning.file}.` : "";
    return `Your settings file was damaged, so portyx started fresh.${kept} Restore a backup in Settings.`;
  }
  if (warning.code === "config_read_only") {
    return "portyx cannot save changes: the data folder is read-only.";
  }
  return (warning as HealthWarning).message;
}

const keyOf = (w: HealthWarning) => `${w.code}:${w.file ?? ""}`;

/**
 * Shows each daemon health warning as a dismissible alert. The `["health"]` query is
 * fetched on mount and again each time the stream (re)connects (`useDaemonEvents`).
 * A fetch failure shows nothing: the offline pill already covers an unreachable daemon.
 */
export function HealthBanner() {
  const health = useQuery({ queryKey: ["health"], queryFn: fetchHealth, retry: false });
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const warnings = (health.data?.warnings ?? []).filter((w) => !dismissed.has(keyOf(w)));
  if (warnings.length === 0) return null;

  return (
    <div className="fixed top-14 left-1/2 z-20 flex w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-2">
      {warnings.map((w) => (
        <div
          key={keyOf(w)}
          role="alert"
          className="glass flex items-start gap-3 rounded-2xl p-3 pl-4 text-foreground text-sm"
        >
          <p className="flex-1">{warningText(w)}</p>
          <button
            type="button"
            aria-label="Dismiss warning"
            onClick={() => setDismissed((prev) => new Set(prev).add(keyOf(w)))}
            className={`grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:text-foreground ${focusRing}`}
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
