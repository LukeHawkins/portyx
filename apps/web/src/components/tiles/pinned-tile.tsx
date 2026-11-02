import { isHttpUrl, type ShortcutsResponse } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShortcutForm, ShortcutIcon } from "@web/components/tiles/shortcuts-tile";
import { FormModal } from "@web/components/ui/form-modal";
import { GlassCard, TileHeader } from "@web/components/ui/glass-card";
import { fetchShortcuts, launchShortcut, reorderShortcuts, updateShortcut } from "@web/lib/api";
import { useRecordShortcut } from "@web/lib/use-record-shortcut";
import { useAiAvailable } from "@web/lib/use-ai-available";
import { useTabIndex } from "@web/lib/use-tab-index";
import { useUiStore } from "@web/store/ui";
import { visibleShortcuts } from "@web/lib/utilities";
import { cn } from "@web/lib/utils";
import { Pin, X } from "lucide-react";
import { type CSSProperties, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { focusRing } from "@web/components/ui/settings-primitives";

/**
 * The pinned quick-launch strip (centre column, DESIGN.md §8): a single row of
 * the shortcuts flagged `pinned`, icon-only for fast launch. Reads the same
 * SSE-fed `shortcuts` cache as the rail. In edit mode (shared via UI store with
 * ShortcutsTile) each item shows an unpin badge and is drag-reorderable; items
 * can also be dragged into the shortcuts rail to unpin them.
 */
export function PinnedTile({ style, className }: { style?: CSSProperties; className?: string }) {
  const queryClient = useQueryClient();
  const tabIndex = useTabIndex("quick-launch");
  const query = useQuery({ queryKey: ["shortcuts"], queryFn: fetchShortcuts });
  const allShortcuts = query.data?.shortcuts ?? [];
  const aiAvailable = useAiAvailable();
  // Tools that need a missing AI backend stay in the config but are hidden here.
  const pinned = visibleShortcuts(allShortcuts, aiAvailable).filter((s) => s.pinned);
  const editing = useUiStore((s) => s.shortcutsEditing);
  const openModalById = useUiStore((s) => s.openModalById);
  const setDraggingPinnedId = useUiStore((s) => s.setDraggingPinnedId);

  const launch = useMutation({ mutationFn: (id: string) => launchShortcut(id) });
  const { record, anchorProps } = useRecordShortcut();
  const edit = useMutation({
    mutationFn: (action: () => Promise<ShortcutsResponse>) => action(),
    onSuccess: (data) => queryClient.setQueryData<ShortcutsResponse>(["shortcuts"], data),
  });

  const dragId = useRef<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [form, setForm] = useState<string | null>(null);
  // The name label of the tile under the pointer or keyboard focus.
  const [label, setLabel] = useState<{ id: string; name: string; x: number; y: number } | null>(null);

  function showLabel(s: { id: string; name: string }, el: HTMLElement) {
    const rect = el.getBoundingClientRect();
    setLabel({ id: s.id, name: s.name, x: rect.left + rect.width / 2, y: rect.bottom + 8 });
  }

  const editTarget = form ? pinned.find((s) => s.id === form) : undefined;

  function handleDrop(targetId: string) {
    const fromId = dragId.current;
    if (!fromId || fromId === targetId) { setDragOverId(null); return; }
    const newIds = reorderIds(allShortcuts.map((s) => s.id), fromId, targetId);
    edit.mutate(() => reorderShortcuts(newIds));
    dragId.current = null;
    setDragOverId(null);
  }

  return (
    <>
      <GlassCard className={cn("flex flex-col gap-4 p-6", className)} style={style}>
        <TileHeader label="Quick Launch" icon={<Pin className="size-3.5" />} className="ql-header" />
        {pinned.length === 0 ? (
          <p className="py-2 text-muted-foreground/70 text-sm">
            Nothing pinned yet. Tick “Pin to Quick Launch” when you add or edit a shortcut.
          </p>
        ) : (
          <div className="flex flex-wrap gap-3">
            {pinned.map((s) => {
              const tileCls = `grid size-11 place-items-center rounded-xl border bg-foreground/[0.04] transition-all ${focusRing} ${
 dragOverId === s.id
 ? "border-accent/60 ring-2 ring-accent/40"
 : `border-border ${editing ? "cursor-grab hover:border-accent/30 hover:bg-foreground/[0.07]" : "hover:border-accent/30 hover:bg-foreground/[0.07]"}`
              }`;
              return (
              // biome-ignore lint/a11y/noStaticElementInteractions: hover and focus only show the name label; the button inside is the control
              <div
                key={s.id}
                className="relative"
                onMouseEnter={(e) => showLabel(s, e.currentTarget)}
                onMouseLeave={() => setLabel(null)}
                onFocus={(e) => showLabel(s, e.currentTarget)}
                onBlur={() => setLabel(null)}
                draggable={editing}
                onDragStart={() => {
                  dragId.current = s.id;
                  setDraggingPinnedId(s.id);
                }}
                onDragOver={(e) => { if (editing) { e.preventDefault(); setDragOverId(s.id); } }}
                onDragLeave={() => setDragOverId(null)}
                onDrop={(e) => { e.preventDefault(); handleDrop(s.id); }}
                onDragEnd={() => {
                  dragId.current = null;
                  setDragOverId(null);
                  setDraggingPinnedId(null);
                }}
              >
                {!editing && s.kind === "url" && isHttpUrl(s.target) ? (
                  <a
                    href={s.target}
                    {...anchorProps(s.id)}
                    tabIndex={tabIndex}
                    aria-label={`Launch ${s.name}`}
                    className={tileCls}
                  >
                    <ShortcutIcon shortcut={s} />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (editing) { setForm(s.id); return; }
                      if (launch.isPending || edit.isPending) return;
                      if (s.kind === "url") return; // non-http(s) target: never navigate or record
                      void record(s.id);
                      if (s.kind === "utility") openModalById(s.target);
                      else launch.mutate(s.id);
                    }}
                    aria-disabled={editing ? false : launch.isPending || edit.isPending}
                    tabIndex={tabIndex}
                    aria-label={editing ? `Edit ${s.name}` : `Launch ${s.name}`}
                    className={`${tileCls} aria-disabled:opacity-50`}
                  >
                    <ShortcutIcon shortcut={s} />
                  </button>
                )}
                {editing && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!edit.isPending) edit.mutate(() => updateShortcut(s.id, { pinned: false }));
                    }}
                    aria-disabled={edit.isPending}
                    tabIndex={tabIndex}
                    aria-label={`Unpin ${s.name}`}
                    className={`-right-1 -top-1 absolute grid size-5 place-items-center rounded-full border border-border bg-background text-muted-foreground shadow-sm transition-colors hover:text-foreground ${focusRing} aria-disabled:opacity-40`}
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
              );
            })}
          </div>
        )}
      </GlassCard>

      {label && !editing && createPortal(
        <div
          aria-hidden
          style={{
            position: "fixed",
            left: label.x,
            top: label.y,
            transform: "translateX(-50%)",
            zIndex: 9999,
            pointerEvents: "none",
          }}
          className="rounded-md border border-border bg-background/95 px-2 py-1 text-[0.7rem] text-foreground shadow-lg backdrop-blur-sm"
        >
          {label.name}
        </div>,
        document.body,
      )}

      {editTarget && (
        <FormModal title={`Edit ${editTarget.name}`} onClose={() => setForm(null)} maxWidth="max-w-md">
          <ShortcutForm
            key={editTarget.id}
            shortcut={editTarget}
            busy={edit.isPending}
            onSubmit={(input) =>
              edit.mutateAsync(() => updateShortcut(editTarget.id, input)).then(() => setForm(null))
            }
          />
        </FormModal>
      )}
    </>
  );
}

function reorderIds(ids: string[], fromId: string, toId: string): string[] {
  const fromIdx = ids.indexOf(fromId);
  const toIdx = ids.indexOf(toId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return ids;
  const result = [...ids];
  result.splice(fromIdx, 1);
  result.splice(toIdx, 0, fromId);
  return result;
}
