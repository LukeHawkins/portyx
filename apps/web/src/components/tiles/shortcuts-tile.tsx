import { isHttpUrl, parseIcon, type ShortcutKind, type ShortcutsResponse, type ShortcutView } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DaemonIcon } from "@web/components/ui/daemon-icon";
import { FormModal } from "@web/components/ui/form-modal";
import { GlassCard, TileHeader } from "@web/components/ui/glass-card";
import { IconPicker, type IconPickerValue } from "@web/components/ui/icon-picker";
import {
  createShortcut,
  fetchApps,
  fetchShortcuts,
  launchShortcut,
  removeShortcut,
  reorderShortcuts,
  type ShortcutEdit,
  updateShortcut,
} from "@web/lib/api";
import { useRecordShortcut } from "@web/lib/use-record-shortcut";
import { usePickerEscape } from "@web/lib/use-picker-escape";
import { useTabIndex } from "@web/lib/use-tab-index";
import { cn } from "@web/lib/utils";
import { useAiAvailable } from "@web/lib/use-ai-available";
import { availableUtilities, findUtility, visibleShortcuts } from "@web/lib/utilities";
import { useUiStore } from "@web/store/ui";
import { Check, ChevronDown, LayoutGrid, MoreHorizontal, Plus, X } from "lucide-react";
import { type CSSProperties, type FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { focusRing } from "@web/components/ui/settings-primitives";

/**
 * The shortcuts rail (right column, DESIGN.md §8): custom launches grouped under
 * small-caps category labels, each a grid of brand-icon tiles. Click a tile to
 * launch it (the daemon runs `open`); the header `Edit` toggle reveals add /
 * edit / remove. Display name + icon are resolved by the daemon and pushed over
 * SSE; name/icon overrides win over the auto-fetched values.
 */
export function ShortcutsTile({ style, className }: { style?: CSSProperties; className?: string }) {
  const queryClient = useQueryClient();
  const tabIndex = useTabIndex("shortcuts");
  const query = useQuery({ queryKey: ["shortcuts"], queryFn: fetchShortcuts });
  const shortcuts = query.data?.shortcuts ?? [];
  const aiAvailable = useAiAvailable();
  // Tools that need a missing AI backend stay in the config but are hidden here.
  const visible = visibleShortcuts(shortcuts, aiAvailable);
  const openModalById = useUiStore((s) => s.openModalById);

  // The acting tab applies a mutation's own response immediately; SSE reconciles
  // the rest (same pattern as the services rail).
  const mutation = useMutation({
    mutationFn: (action: () => Promise<ShortcutsResponse>) => action(),
    onSuccess: (data) => queryClient.setQueryData<ShortcutsResponse>(["shortcuts"], data),
    onError: () => {
      pendingFocus.current = null;
    },
  });
  const launch = useMutation({ mutationFn: (id: string) => launchShortcut(id) });
  const { record } = useRecordShortcut();

  const editing = useUiStore((s) => s.shortcutsEditing);
  const setEditing = useUiStore((s) => s.setShortcutsEditing);
  const draggingPinnedId = useUiStore((s) => s.draggingPinnedId);
  const setDraggingPinnedId = useUiStore((s) => s.setDraggingPinnedId);
  // Which form is open: "add" for a new shortcut, a shortcut id to edit, or null.
  const [form, setForm] = useState<"add" | string | null>(null);
  // Drag-and-drop state (edit mode only).
  const dragId = useRef<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  // After a keyboard Remove the focused button disappears: remember where focus goes next.
  const pendingFocus = useRef<{ removed: string; next: string | null } | null>(null);

  // The first-run card (and anything else) asks for the add form with this window event.
  useEffect(() => {
    const onAdd = () => setForm("add");
    window.addEventListener("portyx:add-shortcut", onAdd);
    return () => window.removeEventListener("portyx:add-shortcut", onAdd);
  }, []);

  // Escape leaves edit mode (a dialog or an open picker handles its own Escape first).
  useEffect(() => {
    if (!editing) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      if (document.querySelector("dialog[open]")) return;
      setEditing(false);
      toggleRef.current?.focus();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [editing, setEditing]);

  // Once the removed shortcut is gone, move focus to the next one, else the add button.
  useEffect(() => {
    const p = pendingFocus.current;
    if (!p || shortcuts.some((s) => s.id === p.removed)) return;
    pendingFocus.current = null;
    const next = p.next
      ? listRef.current?.querySelector<HTMLElement>(`[data-shortcut-id="${CSS.escape(p.next)}"] button`)
      : null;
    (next ?? addRef.current)?.focus();
  });

  // Pinned shortcuts appear in the Pinned tile above; hide them from the rail.
  const groups = groupByCategory(visible.filter((s) => !s.pinned));
  const editTarget =
    typeof form === "string" && form !== "add" ? visible.find((s) => s.id === form) : undefined;

  function closeForm() {
    setForm(null);
  }

  function handleDrop(targetId: string, targetCategory: string) {
    const fromId = dragId.current ?? draggingPinnedId;
    if (!fromId || fromId === targetId) { setDragOverId(null); return; }
    const fromItem = shortcuts.find((s) => s.id === fromId);
    if (!fromItem) { setDragOverId(null); return; }
    if (fromItem.pinned) {
      mutation.mutate(() => updateShortcut(fromId, { pinned: false, category: targetCategory }));
    } else if (fromItem.category === targetCategory) {
      mutation.mutate(() => reorderShortcuts(computeReorder(shortcuts.map((s) => s.id), fromId, targetId)));
    } else {
      mutation.mutate(() => updateShortcut(fromId, { category: targetCategory }));
    }
    dragId.current = null;
    setDragOverId(null);
    setDraggingPinnedId(null);
  }

  function removeShortcutById(id: string) {
    const flat = groups.flatMap(([, items]) => items.map((s) => s.id));
    const i = flat.indexOf(id);
    pendingFocus.current = { removed: id, next: flat[i + 1] ?? flat[i - 1] ?? null };
    mutation.mutate(() => removeShortcut(id));
  }

  const modalTitle = editTarget ? `Edit ${editTarget.name}` : "Add Shortcut";

  return (
    <>
      <GlassCard className={cn("flex min-h-0 flex-col gap-5 p-6", className)} style={style}>
        <TileHeader
          label="Shortcuts"
          icon={<LayoutGrid className="size-3.5" />}
          trailing={
            <span className="flex items-center gap-2.5">
              <button
                ref={addRef}
                type="button"
                tabIndex={tabIndex}
                onClick={() => setForm("add")}
                aria-label="Add a shortcut"
                className={`grid size-5 place-items-center rounded-md text-muted-foreground/80 transition-colors hover:bg-foreground/[0.06] hover:text-foreground ${focusRing}`}
              >
                <Plus className="size-3.5" />
              </button>
              <button
                ref={toggleRef}
                type="button"
                tabIndex={tabIndex}
                onClick={() => {
                  setEditing(!editing);
                  closeForm();
                }}
                aria-pressed={editing}
                aria-label={editing ? "Done editing" : "Edit shortcuts"}
                className={`grid size-5 place-items-center rounded-md text-muted-foreground/80 transition-colors hover:bg-foreground/[0.06] hover:text-foreground ${focusRing}`}
              >
                {editing ? <Check className="size-3.5" /> : <MoreHorizontal className="size-3.5" />}
              </button>
            </span>
          }
        />

        <div ref={listRef} className="-mr-2 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pr-2">
          {query.isError ? (
            <Empty text="Daemon offline. Retrying…" />
          ) : query.isLoading ? (
            <Skeleton />
          ) : visible.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-4">
              <Empty text="No shortcuts yet. Add a URL or an app" />
              <button
                type="button"
                tabIndex={tabIndex}
                onClick={() => setForm("add")}
                className={`rounded-lg bg-accent/90 px-3 py-1.5 font-medium text-accent-foreground text-sm transition-colors hover:bg-accent ${focusRing}`}
              >
                Add your first shortcut
              </button>
            </div>
          ) : groups.length === 0 ? (
            <Empty text="All your shortcuts are pinned to Quick Launch" />
          ) : (
            groups.map(([category, items]) => (
              <ShortcutGroup
                key={category}
                label={category}
                items={items}
                editing={editing}
                busy={launch.isPending}
                removing={mutation.isPending}
                dragOverId={dragOverId}
                onLaunch={(id, kind, target) => {
                  if (kind === "utility") {
                    void record(id);
                    openModalById(target);
                  } else if (kind === "url") {
                    // Only http(s) targets may navigate (and be recorded): never javascript:/data:.
                    if (isHttpUrl(target)) {
                      void record(id);
                      window.location.href = target;
                    }
                  } else {
                    void record(id);
                    launch.mutate(id);
                  }
                }}
                onEdit={(id) => setForm(id)}
                onRemove={removeShortcutById}
                onDragStart={(id) => { dragId.current = id; }}
                onDragOver={(id) => setDragOverId(id)}
                onDragLeave={() => setDragOverId(null)}
                onDrop={(targetId) => handleDrop(targetId, category)}
                onDragEnd={() => { dragId.current = null; setDragOverId(null); }}
              />
            ))
          )}
        </div>
      </GlassCard>

      {(form === "add" || editTarget) && (
        <FormModal title={modalTitle} onClose={closeForm} maxWidth="max-w-md">
          <ShortcutForm
            key={editTarget?.id ?? "add"}
            shortcut={editTarget}
            busy={mutation.isPending}
            existingCategories={groups.map(([cat]) => cat)}
            // A rejected save (such as the daemon's 400 for a bad URL) keeps the dialog open.
            onSubmit={(input) =>
              mutation
                .mutateAsync(() =>
                  editTarget ? updateShortcut(editTarget.id, input) : createShortcut(asCreate(input)),
                )
                .then(closeForm)
            }
          />
        </FormModal>
      )}
    </>
  );
}

/** Group shortcuts by category, preserving first-seen category order. */
function groupByCategory(shortcuts: ShortcutView[]): [string, ShortcutView[]][] {
  const groups = new Map<string, ShortcutView[]>();
  for (const s of shortcuts) {
    const list = groups.get(s.category);
    if (list) list.push(s);
    else groups.set(s.category, [s]);
  }
  return [...groups];
}

interface ShortcutGroupProps {
  label: string;
  items: ShortcutView[];
  editing: boolean;
  busy: boolean;
  /** A shortcut change (such as a delete) is in flight. */
  removing: boolean;
  dragOverId: string | null;
  onLaunch: (id: string, kind: ShortcutView["kind"], target: string) => void;
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
  onDragStart: (id: string) => void;
  onDragOver: (id: string) => void;
  onDragLeave: () => void;
  onDrop: (targetId: string) => void;
  onDragEnd: () => void;
}

/** A category section: small-caps label + a grid of shortcut tiles. */
function ShortcutGroup({
  label, items, editing, busy, removing, dragOverId,
  onLaunch, onEdit, onRemove,
  onDragStart, onDragOver, onDragLeave, onDrop, onDragEnd,
}: ShortcutGroupProps) {
  return (
    <div className="flex flex-col gap-3">
      <span className="font-medium text-[0.68rem] text-muted-foreground/80 uppercase tracking-[0.18em]">
        {label}
      </span>
      <div className="grid grid-cols-[repeat(auto-fill,3rem)] justify-start gap-3">
        {items.map((s) => (
          <ShortcutItem
            key={s.id}
            shortcut={s}
            editing={editing}
            busy={busy}
            removing={removing}
            isDragOver={dragOverId === s.id}
            onLaunch={() => onLaunch(s.id, s.kind, s.target)}
            onEdit={() => onEdit(s.id)}
            onRemove={() => onRemove(s.id)}
            onDragStart={() => onDragStart(s.id)}
            onDragOver={() => onDragOver(s.id)}
            onDragLeave={onDragLeave}
            onDrop={() => onDrop(s.id)}
            onDragEnd={onDragEnd}
          />
        ))}
      </div>
    </div>
  );
}

interface ShortcutItemProps {
  shortcut: ShortcutView;
  editing: boolean;
  busy: boolean;
  removing: boolean;
  isDragOver: boolean;
  onLaunch: () => void;
  onEdit: () => void;
  onRemove: () => void;
  onDragStart: () => void;
  onDragOver: () => void;
  onDragLeave: () => void;
  onDrop: () => void;
  onDragEnd: () => void;
}

/** One launch tile: a brand icon + label. Launches on click; edits when editing. */
function ShortcutItem({ shortcut, editing, busy, removing, isDragOver, onLaunch, onEdit, onRemove, onDragStart, onDragOver, onDragLeave, onDrop, onDragEnd }: ShortcutItemProps) {
  const tabIndex = useTabIndex("shortcuts");
  const showLabels = useUiStore((s) => s.showShortcutLabels);
  const { anchorProps } = useRecordShortcut();
  const tileRef = useRef<HTMLElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number; bottom: number } | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: timer cleanup only needs to fire on unmount
  useEffect(() => () => clearTimeout(timerRef.current), []);

  function handleMouseEnter() {
    if (showLabels || editing) return;
    timerRef.current = setTimeout(() => {
      const rect = tileRef.current?.getBoundingClientRect();
      if (rect) setTooltipPos({ x: rect.left + rect.width / 2, y: rect.top, bottom: rect.bottom });
    }, 300);
  }

  function handleMouseLeave() {
    clearTimeout(timerRef.current);
    setTooltipPos(null);
  }

  const tileClassName = `grid size-12 place-items-center rounded-xl border bg-foreground/[0.04] transition-all hover:bg-foreground/[0.07] ${focusRing} ${isDragOver ? "border-accent/60 ring-2 ring-accent/40" : "border-border hover:border-accent/30"}`;

  return (
    <div
      className="group relative flex flex-col items-center gap-1.5"
      data-shortcut-id={shortcut.id}
      draggable={editing}
      onDragStart={onDragStart}
      onDragOver={(e) => { e.preventDefault(); onDragOver(); }}
      onDragLeave={onDragLeave}
      onDrop={(e) => { e.preventDefault(); onDrop(); }}
      onDragEnd={onDragEnd}
    >
      {!editing && shortcut.kind === "url" && isHttpUrl(shortcut.target) ? (
        <a
          ref={(el) => { tileRef.current = el; }}
          href={shortcut.target}
          {...anchorProps(shortcut.id)}
          tabIndex={tabIndex}
          aria-label={`Launch ${shortcut.name}`}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          className={tileClassName}
        >
          <ShortcutIcon shortcut={shortcut} />
        </a>
      ) : (
        <button
          ref={(el) => { tileRef.current = el; }}
          type="button"
          tabIndex={tabIndex}
          onClick={() => {
            if (busy && !editing) return;
            (editing ? onEdit : onLaunch)();
          }}
          aria-disabled={busy && !editing}
          aria-label={editing ? `Edit ${shortcut.name}` : `Launch ${shortcut.name}`}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          className={`${tileClassName} aria-disabled:opacity-50`}
        >
          <ShortcutIcon shortcut={shortcut} />
        </button>
      )}
      {showLabels && (
        <span
          className="w-full truncate text-center text-[0.7rem] text-muted-foreground"
          title={shortcut.name}
        >
          {shortcut.name}
        </span>
      )}
      {editing && (
        <button
          type="button"
          tabIndex={tabIndex}
          onClick={() => {
            if (!removing) onRemove();
          }}
          aria-disabled={removing}
          aria-label={`Remove ${shortcut.name}`}
          className={`-right-1 -top-1 absolute grid size-5 place-items-center rounded-full border border-border bg-background text-muted-foreground shadow-sm transition-colors hover:text-foreground ${focusRing} aria-disabled:opacity-40`}
        >
          <X className="size-3" />
        </button>
      )}
      {tooltipPos && createPortal(
        (() => {
          const spaceBelow = window.innerHeight - tooltipPos.bottom;
          const placeAbove = spaceBelow < 40;
          return (
            <div
              style={{
                position: "fixed",
                left: tooltipPos.x,
                top: placeAbove ? tooltipPos.y - 8 : tooltipPos.bottom + 8,
                transform: placeAbove ? "translate(-50%, -100%)" : "translate(-50%, 0)",
                zIndex: 9999,
                pointerEvents: "none",
              }}
              className="rounded-md border border-border bg-background/95 px-2 py-1 text-[0.7rem] text-foreground shadow-lg backdrop-blur-sm"
            >
              {shortcut.name}
            </div>
          );
        })(),
        document.body,
      )}
    </div>
  );
}

/** The favicon image, falling back to a tinted letter glyph (apps, or a failed fetch). */
export function ShortcutIcon({ shortcut }: { shortcut: ShortcutView }) {
  // All hooks at top — hooks must not be called conditionally.
  // Track *which* URL failed so an edited iconUrl auto-clears the failure state.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [failedIcon, setFailedIcon] = useState<string | null>(null);

  // Structured icon (Simple Icons / Lucide): the daemon resolves it to SVG, the browser
  // renders the URL. No icon catalog is bundled.
  if (shortcut.icon && parseIcon(shortcut.icon) && failedIcon !== shortcut.icon) {
    return (
      <DaemonIcon
        icon={shortcut.icon}
        className="size-6 text-foreground/75"
        onError={() => setFailedIcon(shortcut.icon ?? null)}
      />
    );
  }

  // URL-based icon (auto-fetched favicon or manual override)
  const failed = failedUrl !== null && failedUrl === shortcut.iconUrl;
  if (shortcut.iconUrl && !failed) {
    return (
      <img
        src={shortcut.iconUrl}
        alt=""
        className="size-6 rounded"
        onError={() => setFailedUrl(shortcut.iconUrl ?? null)}
      />
    );
  }

  // Letter glyph fallback
  const hue = hueFromString(shortcut.target);
  return (
    <span
      aria-hidden
      className="grid size-7 place-items-center rounded-lg font-semibold text-[0.8rem] text-white"
      style={{ background: `oklch(0.58 0.13 ${hue})` }}
    >
      {firstGrapheme(shortcut.name).toUpperCase()}
    </span>
  );
}

/** The first user-perceived character, so an emoji-first name shows the emoji whole. */
export function firstGrapheme(text: string): string {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const first = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)[Symbol.iterator]().next();
    return first.done ? "" : first.value.segment;
  }
  return Array.from(text)[0] ?? "";
}

/** Stable hue [0,360) derived from a string, for the letter-glyph fallback tile. */
/** Move `fromId` to `toId`'s position in an array of IDs (for DnD reorder). */
function computeReorder(ids: string[], fromId: string, toId: string): string[] {
  const fromIdx = ids.indexOf(fromId);
  const toIdx = ids.indexOf(toId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return ids;
  const result = [...ids];
  result.splice(fromIdx, 1);
  result.splice(toIdx, 0, fromId);
  return result;
}

function hueFromString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) hash = (hash * 31 + value.charCodeAt(i)) % 360;
  return hash;
}

/** shadcn-style select: a styled trigger button + dropdown list. */
function SelectField({
  value,
  options,
  onChange,
  ariaLabel,
  fieldClass,
}: {
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (v: string) => void;
  ariaLabel: string;
  fieldClass: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  usePickerEscape({
    open,
    listVisible: open,
    close: () => setOpen(false),
    returnFocusRef: triggerRef,
    containerRef,
  });
  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        data-autofocus
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((v) => !v)}
        className={`${fieldClass} flex w-full cursor-pointer items-center justify-between gap-2`}
      >
        <span className="truncate">{selected?.label ?? "Select…"}</span>
        <ChevronDown
          aria-hidden
          className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <ul
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-52 overflow-y-auto rounded-lg border border-border bg-popover py-1 shadow-xl"
        >
          {options.map((o) => (
            <li key={o.value} role="option" aria-selected={value === o.value}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm transition-colors hover:bg-foreground/[0.06] ${
                  value === o.value ? "text-foreground" : "text-foreground/70"
                }`}
              >
                <span className="size-3.5 shrink-0">
                  {value === o.value && <Check className="size-3.5 text-accent" />}
                </span>
                {o.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Combobox for category: dropdown of existing groups + free-type to create new. */
function CategoryCombobox({
  value,
  options,
  onChange,
}: {
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Escape refocuses the input; that focus must not reopen the list.
  const refocusing = useRef(false);
  const hasList = options.some((o) => !value || o.toLowerCase().includes(value.toLowerCase()));
  usePickerEscape({
    open,
    listVisible: open && hasList,
    close: () => {
      refocusing.current = true;
      queueMicrotask(() => {
        refocusing.current = false;
      });
      setOpen(false);
    },
    returnFocusRef: inputRef,
    containerRef,
  });

  const filtered = options.filter(
    (o) => !value || o.toLowerCase().includes(value.toLowerCase()),
  );

  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  const inputCls =
    `w-full rounded-lg border border-border bg-foreground/[0.04] py-1.5 pl-2.5 pr-8 text-foreground text-sm placeholder:text-muted-foreground focus-visible:border-accent/40 ${focusRing}`;

  return (
    <div ref={containerRef} className="relative">
      <input
        ref={inputRef}
        id="sc-cat"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => {
          if (!refocusing.current) setOpen(true);
        }}
        placeholder="General"
        aria-label="Category"
        autoComplete="off"
        className={inputCls}
      />
      <button
        type="button"
        aria-label="Show categories"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
      >
        <ChevronDown className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && filtered.length > 0 && (
        <ul className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-lg border border-border bg-popover py-1 shadow-xl">
          {filtered.map((cat) => (
            <li key={cat}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(cat);
                  setOpen(false);
                }}
                className="w-full px-3 py-1.5 text-left text-sm text-foreground hover:bg-foreground/[0.06]"
              >
                {cat}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export interface ShortcutFormProps {
  /** The shortcut being edited, or undefined when adding. */
  shortcut?: ShortcutView;
  busy: boolean;
  existingCategories?: string[];
  /** May return a promise: a rejection keeps the form open and shows its message. */
  onSubmit: (input: ShortcutEdit & { kind: ShortcutKind; target: string }) => void | Promise<unknown>;
}

/** Add/edit form: kind toggle, target/utility picker, optional name + icon + category. */
export function ShortcutForm({ shortcut, busy, existingCategories = [], onSubmit }: ShortcutFormProps) {
  const aiAvailable = useAiAvailable();
  const tools = availableUtilities(aiAvailable);
  const [kind, setKind] = useState<ShortcutKind>(shortcut?.kind ?? "url");
  const [target, setTarget] = useState(shortcut?.target ?? "");
  const [name, setName] = useState(shortcut?.name ?? "");
  const [icon, setIcon] = useState<string | null>(shortcut?.icon ?? null);
  // `ShortcutView.iconUrl` may be the daemon-served cached favicon (a relative path). That is
  // a resolved value, never a user override: show it, but never send it back.
  const resolvedIconUrl = shortcut?.iconUrl && !/^https?:\/\//i.test(shortcut.iconUrl) ? shortcut.iconUrl : "";
  const [iconUrl, setIconUrl] = useState(resolvedIconUrl ? "" : (shortcut?.iconUrl ?? ""));
  // Edit mode: icon fields go in the PATCH only after the user changes them in the IconPicker.
  const [iconDirty, setIconDirty] = useState(false);
  const [category, setCategory] = useState(shortcut?.category ?? "");
  const [pinned, setPinned] = useState(shortcut?.pinned ?? false);
  const targetRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // The dialog focuses the `data-autofocus` field on open; refocus only when the kind changes.
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    if (kind !== "utility" && kind !== "app") targetRef.current?.focus();
  }, [kind]);

  function switchKind(k: ShortcutKind) {
    setKind(k);
    if (k === "utility" && !shortcut) {
      // Pre-fill from the first registered utility so the form is ready to submit.
      const first = tools[0];
      if (first) {
        setTarget(first.id);
        setName(first.name);
        setIcon(first.icon);
        setIconUrl("");
      }
    } else if (!shortcut) {
      setTarget("");
      setName("");
      setIcon(null);
    }
  }

  function selectUtility(id: string) {
    setTarget(id);
    const u = findUtility(id);
    if (u && !shortcut) {
      setName(u.name);
      setIcon(u.icon);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = target.trim();
    if (!trimmed || busy || saving) return;
    setError(null);
    setSaving(true);
    try {
      await onSubmit({
      kind,
      target: trimmed,
      name: name.trim() ? name.trim() : shortcut ? null : undefined,
      ...(!shortcut || iconDirty
        ? {
            icon: icon ?? (shortcut ? null : undefined),
            iconUrl: iconUrl.trim() ? iconUrl.trim() : shortcut ? null : undefined,
          }
        : {}),
      // Empty category → "General" (the daemon default). Sending undefined would
      // drop the key from the PATCH body, leaving the existing value unchanged.
      category: category.trim() || "General",
      pinned,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the shortcut");
      setSaving(false);
      return;
    }
    setSaving(false);
  }

  const field =
    `rounded-lg border border-border bg-foreground/[0.04] px-2.5 py-1.5 text-foreground text-sm placeholder:text-muted-foreground focus-visible:border-accent/40 ${focusRing}`;
  const labelCls = "text-xs font-medium text-muted-foreground";

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex gap-1.5">
        {(tools.length > 0 || kind === "utility" ? (["url", "app", "utility"] as const) : (["url", "app"] as const)).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => switchKind(k)}
            aria-pressed={kind === k}
            className={`flex-1 rounded-md px-2 py-1 font-medium text-xs uppercase tracking-wide transition-colors ${focusRing} ${
 kind === k
 ? "bg-accent/90 text-accent-foreground"
 : "bg-foreground/[0.05] text-muted-foreground hover:text-foreground"
 }`}
          >
            {k === "url" ? "URL" : k === "app" ? "App" : "Tool"}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-1">
        <span className={labelCls}>
          {kind === "utility" ? "Built-in tool" : kind === "app" ? "App" : "URL"}
        </span>
        {kind === "utility" ? (
          <SelectField
            value={target}
            options={tools.map((u) => ({ value: u.id, label: `${u.name}: ${u.description}` }))}
            onChange={selectUtility}
            ariaLabel="Built-in tool"
            fieldClass={field}
          />
        ) : kind === "app" ? (
          <>
            <AppPicker
              value={target}
              fieldClass={field}
              onValueChange={(appName) => {
                setTarget(appName);
                if (!shortcut) setName(appName);
              }}
            />
            <p className="px-0.5 text-[0.65rem] text-muted-foreground/60">
              Type to search installed apps
            </p>
          </>
        ) : (
          <input
            ref={targetRef}
            data-autofocus
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="https://example.com"
            aria-label="URL"
            aria-invalid={error ? true : undefined}
            className={field}
          />
        )}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="sc-name" className={labelCls}>
          Name
        </label>
        <input
          id="sc-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Optional: filled in from the target"
          aria-label="Name"
          className={field}
        />
      </div>

      <div className="flex flex-col gap-1">
        <span className={labelCls}>Icon</span>
        <IconPicker
          icon={icon ?? undefined}
          iconUrl={iconUrl || (iconDirty ? undefined : resolvedIconUrl) || undefined}
          onChange={(v: IconPickerValue) => {
            setIconDirty(true);
            if (v.icon !== undefined) setIcon(v.icon ?? null);
            if (v.iconUrl !== undefined) setIconUrl(v.iconUrl ?? "");
          }}
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="sc-cat" className={labelCls}>
          Category
        </label>
        <CategoryCombobox
          value={category}
          options={existingCategories}
          onChange={setCategory}
        />
      </div>

      <button
        type="button"
        onClick={() => setPinned((v) => !v)}
        aria-pressed={pinned}
        className={`flex items-center gap-2 rounded-lg px-1 py-0.5 text-muted-foreground text-sm transition-colors hover:text-foreground ${focusRing}`}
      >
        <span
          aria-hidden
          className={`grid size-4 place-items-center rounded border ${
            pinned ? "border-accent bg-accent/90 text-accent-foreground" : "border-border"
          }`}
        >
          {pinned && <Check className="size-3" />}
        </span>
        Pin to Quick Launch
      </button>
      <p className="-mt-1.5 px-1 text-[0.65rem] text-muted-foreground/60">
        Pinned shortcuts show in the Quick Launch tile instead of this list.
      </p>
      {error && (
        <p role="alert" className="px-0.5 text-destructive text-xs">
          {error}
        </p>
      )}
      <button
        type="submit"
        aria-disabled={busy}
        className={`rounded-lg bg-accent/90 px-3 py-2 font-medium text-accent-foreground text-sm transition-colors hover:bg-accent ${focusRing} aria-disabled:opacity-50`}
      >
        {shortcut ? "Save" : "Add"}
      </button>
    </form>
  );
}

interface AppPickerProps {
  value: string;
  fieldClass: string;
  onValueChange: (name: string) => void;
}

/** Searchable combobox for picking an installed macOS app. */
function AppPicker({ value, fieldClass, onValueChange }: AppPickerProps) {
  const [query, setQuery] = useState(value);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const appsQuery = useQuery({ queryKey: ["apps"], queryFn: fetchApps, staleTime: Infinity });
  const apps = appsQuery.data?.apps ?? [];
  const q = query.toLowerCase();
  const filtered = q ? apps.filter((a) => a.name.toLowerCase().includes(q)).slice(0, 9) : [];
  usePickerEscape({
    open,
    listVisible: open && filtered.length > 0,
    close: () => setOpen(false),
    returnFocusRef: inputRef,
    containerRef,
  });

  useEffect(() => {
    setQuery(value);
  }, [value]);

  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  return (
    <div ref={containerRef} className="relative">
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          onValueChange(e.target.value);
          setOpen(true);
        }}
        // The list opens on typing, a click or ArrowDown, never on the initial programmatic focus.
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setOpen(true);
        }}
        placeholder="Type app name…"
        data-autofocus
        aria-label="Target app"
        aria-autocomplete="list"
        aria-expanded={open && filtered.length > 0}
        className={fieldClass}
      />
      {open && filtered.length > 0 && (
        <div className="absolute top-full left-0 right-0 z-40 mt-1 max-h-52 overflow-y-auto rounded-lg border border-border bg-background/95 shadow-lg backdrop-blur-sm">
          {filtered.map((app) => (
            <button
              key={app.path}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setQuery(app.name);
                onValueChange(app.name);
                setOpen(false);
              }}
              className="flex w-full items-center px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:bg-foreground/[0.06]"
            >
              {app.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Narrow a submitted form value to the create payload (drops `null` name/icon clears). */
function asCreate(input: ShortcutEdit & { kind: ShortcutKind; target: string }) {
  return {
    kind: input.kind,
    target: input.target,
    name: input.name ?? undefined,
    icon: input.icon ?? undefined,
    iconUrl: input.iconUrl ?? undefined,
    category: input.category,
    pinned: input.pinned,
  };
}

/** Quiet, inviting empty/offline state (DESIGN.md §7). */
function Empty({ text }: { text: string }) {
  return <p className="py-6 text-center text-muted-foreground/70 text-sm">{text}</p>;
}

/** Faint placeholder grid while the first snapshot loads. */
function Skeleton() {
  return (
    <div className="flex flex-col gap-3">
      <span className="h-2.5 w-20 rounded bg-foreground/[0.07]" />
      <div className="grid grid-cols-[repeat(auto-fill,3rem)] justify-start gap-3">
        {[0, 1, 2, 3, 4].map((n) => (
          <div key={n} className="flex flex-col items-center gap-1.5">
            <span className="size-12 rounded-xl bg-foreground/[0.05]" />
            <span className="h-2 w-10 rounded bg-foreground/[0.04]" />
          </div>
        ))}
      </div>
    </div>
  );
}
