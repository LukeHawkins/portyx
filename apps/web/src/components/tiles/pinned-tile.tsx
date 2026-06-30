import { useMutation, useQuery } from "@tanstack/react-query";
import { ShortcutIcon } from "@web/components/tiles/shortcuts-tile";
import { GlassCard, TileHeader } from "@web/components/ui/glass-card";
import { fetchShortcuts, launchShortcut } from "@web/lib/api";
import { useUiStore } from "@web/store/ui";
import { Pin } from "lucide-react";
import type { CSSProperties } from "react";

/**
 * The pinned quick-launch strip (centre column, DESIGN.md §8): a single row of
 * the shortcuts flagged `pinned`, icon-only for fast launch. Reads the same
 * SSE-fed `shortcuts` cache as the rail and launches on click (the daemon runs
 * `open`); pinning itself happens in the Shortcuts rail's edit mode.
 */
export function PinnedTile({ style }: { style?: CSSProperties }) {
  const query = useQuery({ queryKey: ["shortcuts"], queryFn: fetchShortcuts });
  const pinned = (query.data?.shortcuts ?? []).filter((s) => s.pinned);
  const launch = useMutation({ mutationFn: (id: string) => launchShortcut(id) });
  const openModalById = useUiStore((s) => s.openModalById);

  return (
    <GlassCard className="flex flex-col gap-4 p-6" style={style}>
      <TileHeader label="Pinned" icon={<Pin className="size-3.5" />} trailing="Quick launch" />
      {pinned.length === 0 ? (
        <p className="py-2 text-muted-foreground/70 text-sm">
          Pin a shortcut in the rail for quick launch
        </p>
      ) : (
        <div className="flex flex-wrap gap-3">
          {pinned.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => s.kind === "utility" ? openModalById(s.target) : launch.mutate(s.id)}
              disabled={launch.isPending}
              aria-label={`Launch ${s.name}`}
              title={s.name}
              className="grid size-11 place-items-center rounded-xl border border-border bg-foreground/[0.04] transition-all hover:-translate-y-0.5 hover:border-accent/30 hover:bg-foreground/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50"
            >
              <ShortcutIcon shortcut={s} />
            </button>
          ))}
        </div>
      )}
    </GlassCard>
  );
}
