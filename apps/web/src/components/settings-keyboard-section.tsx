import {
  DEFAULT_TAB_PRIORITY,
  isTabPriority,
  type PortyxConfig,
  TAB_TARGETS,
  type TabTarget,
} from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { focusRing, SectionLabel } from "@web/components/ui/settings-primitives";
import { fetchConfig, patchConfig } from "@web/lib/api";
import { useEffect, useRef } from "react";

const buttonCls = `rounded-lg border border-border bg-foreground/[0.04] px-2.5 py-1 font-medium text-foreground text-xs transition-colors hover:bg-foreground/[0.08] aria-disabled:opacity-40 ${focusRing}`;

/** Human labels for the Tab targets. */
const LABELS: Record<TabTarget, string> = {
  search: "Search",
  "quick-launch": "Quick Launch",
  shortcuts: "Shortcuts",
  services: "Localhost services",
  todos: "To-dos",
  "now-playing": "Now Playing",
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
    onError: () => {
      pendingFocus.current = null;
    },
  });
  const busy = save.isPending;

  // The controls by "<target>:<up|down|remove>" (and "add"), so focus can follow a change.
  const buttons = useRef(new Map<string, HTMLElement | null>());
  const pendingFocus = useRef<string | null>(null);
  const order = priority.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: run after each order change
  useEffect(() => {
    const key = pendingFocus.current;
    if (key === null) return;
    pendingFocus.current = null;
    buttons.current.get(key)?.focus();
  }, [order]);

  function commit(next: TabTarget[], focusKey: string | null = null) {
    if (busy) return;
    pendingFocus.current = focusKey;
    save.mutate(next);
  }

  /** After Remove: the next row's Remove button, else the previous row's, else the Add control. */
  function removeFocusKey(index: number): string {
    const neighbour = priority[index + 1] ?? priority[index - 1];
    return neighbour ? `${neighbour}:remove` : "add";
  }

  function move(index: number, by: -1 | 1) {
    if (busy) return;
    const target = priority[index];
    const to = index + by;
    // At the new edge the pressed button is disabled: focus the row's other button.
    const atEdge = by === -1 ? to === 0 : to === priority.length - 1;
    const dir = by === -1 ? "up" : "down";
    const other = dir === "up" ? "down" : "up";
    pendingFocus.current = `${target}:${atEdge ? other : dir}`;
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
                ref={(el) => {
                  buttons.current.set(`${target}:up`, el);
                }}
                aria-disabled={i === 0 || busy}
                onClick={() => i > 0 && move(i, -1)}
                className={buttonCls}
              >
                Move up
              </button>
              <button
                type="button"
                aria-label={`Move down ${LABELS[target]}`}
                ref={(el) => {
                  buttons.current.set(`${target}:down`, el);
                }}
                aria-disabled={i === priority.length - 1 || busy}
                onClick={() => i < priority.length - 1 && move(i, 1)}
                className={buttonCls}
              >
                Move down
              </button>
              <button
                type="button"
                aria-label={`Remove ${LABELS[target]}`}
                ref={(el) => {
                  buttons.current.set(`${target}:remove`, el);
                }}
                aria-disabled={busy}
                onClick={() =>
                  commit(
                    priority.filter((t) => t !== target),
                    removeFocusKey(i),
                  )
                }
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
            ref={(el) => {
              buttons.current.set("add", el);
            }}
            value=""
            aria-disabled={busy}
            onChange={(e) => {
              const value = e.target.value;
              if (!isTabPriority([value])) return;
              // The Add control stays while options remain. When this fills the list, it
              // goes away: focus the row just added.
              commit(
                [...priority, value as TabTarget],
                available.length > 1 ? "add" : `${value}:remove`,
              );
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
          aria-disabled={busy}
          onClick={() => commit([...DEFAULT_TAB_PRIORITY])}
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
