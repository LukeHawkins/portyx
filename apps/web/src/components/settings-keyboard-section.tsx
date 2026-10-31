import {
  DEFAULT_TAB_PRIORITY,
  isTabPriority,
  type PortyxConfig,
  TAB_TARGETS,
  type TabTarget,
} from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SectionLabel } from "@web/components/ui/settings-primitives";
import { fetchConfig, patchConfig } from "@web/lib/api";

const buttonCls =
  "rounded-lg border border-border bg-foreground/[0.04] px-2.5 py-1 font-medium text-foreground text-xs transition-colors hover:bg-foreground/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40";

/** Human labels for the Tab targets. */
const LABELS: Record<TabTarget, string> = {
  search: "Search",
  "quick-launch": "Quick Launch",
  shortcuts: "Shortcuts",
  services: "Localhost services",
  todos: "To-dos",
  "now-playing": "Now Playing",
  weather: "Weather",
  controls: "Dashboard controls",
};

/**
 * Keyboard Tab order: the areas that get the first Tab stops, in order. Every
 * change saves at once through PATCH (`tabPriority`).
 */
export function KeyboardSection() {
  const queryClient = useQueryClient();
  const config = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  const stored = config.data?.settings.tabPriority;
  const priority: TabTarget[] = isTabPriority(stored) ? stored : [...DEFAULT_TAB_PRIORITY];
  const available = TAB_TARGETS.filter((t) => !priority.includes(t));

  const save = useMutation({
    mutationFn: (next: TabTarget[]) => patchConfig({ tabPriority: next }),
    onSuccess: (newConfig) => queryClient.setQueryData<PortyxConfig>(["config"], newConfig),
  });

  function move(index: number, by: -1 | 1) {
    const next = [...priority];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item);
    save.mutate(next);
  }

  return (
    <div>
      <SectionLabel>Keyboard</SectionLabel>
      <p className="mb-2 px-1 text-[0.65rem] text-muted-foreground/50">
        These areas get the first Tab stops, in this order. Everything else follows in page order.
      </p>
      <ol className="space-y-1.5">
        {priority.map((target, i) => (
          <li key={target} className="flex items-center justify-between gap-3 px-1">
            <span className="text-foreground text-sm">
              {i + 1}. {LABELS[target]}
            </span>
            <span className="flex shrink-0 gap-1.5">
              <button
                type="button"
                aria-label={`Move up ${LABELS[target]}`}
                disabled={i === 0 || save.isPending}
                onClick={() => move(i, -1)}
                className={buttonCls}
              >
                Move up
              </button>
              <button
                type="button"
                aria-label={`Move down ${LABELS[target]}`}
                disabled={i === priority.length - 1 || save.isPending}
                onClick={() => move(i, 1)}
                className={buttonCls}
              >
                Move down
              </button>
              <button
                type="button"
                aria-label={`Remove ${LABELS[target]}`}
                disabled={save.isPending}
                onClick={() => save.mutate(priority.filter((t) => t !== target))}
                className={buttonCls}
              >
                Remove
              </button>
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex items-center justify-between gap-3 px-1">
        {available.length > 0 ? (
          <select
            aria-label="Add area"
            value=""
            disabled={save.isPending}
            onChange={(e) => {
              const value = e.target.value;
              if (isTabPriority([value])) save.mutate([...priority, value as TabTarget]);
            }}
            className={`${buttonCls} bg-transparent`}
          >
            <option value="">Add…</option>
            {available.map((t) => (
              <option key={t} value={t}>
                {LABELS[t]}
              </option>
            ))}
          </select>
        ) : (
          <span />
        )}
        <button
          type="button"
          disabled={save.isPending}
          onClick={() => save.mutate([...DEFAULT_TAB_PRIORITY])}
          className={buttonCls}
        >
          Reset to default
        </button>
      </div>
      {save.isError && (
        <p className="mt-2 text-destructive text-sm">
          Could not save the Tab order. Check the daemon.
        </p>
      )}
    </div>
  );
}
