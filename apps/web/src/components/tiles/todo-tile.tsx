import type { TodoItem, TodosResponse } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FormModal } from "@web/components/ui/form-modal";
import { GlassCard, TileHeader } from "@web/components/ui/glass-card";
import { createTodo, fetchTodos, removeTodo, updateTodo } from "@web/lib/api";
import { useTabIndex } from "@web/lib/use-tab-index";
import { cn } from "@web/lib/utils";
import { Check, ListTodo, Loader2, Plus, X } from "lucide-react";
import { type CSSProperties, type FormEvent, useRef, useState } from "react";
import { focusRing } from "@web/components/ui/settings-primitives";

/**
 * The to-do rail (top of the left column): a low-friction list synced with Apple
 * Reminders (and so with iPhone over iCloud — DECISIONS.md). Type-and-Enter to add;
 * click the circle to complete (it's marked done in Reminders and leaves the list);
 * hover to delete. Only open items are shown — the daemon syncs incomplete reminders
 * only. A faint spinner marks an item still syncing to Reminders; a small amber dot
 * marks one whose last sync failed (it retries on its own); both show only while
 * Reminders sync is on, otherwise one quiet line says the list is local only. Fed live over SSE — every
 * change lands in the daemon's local cache instantly and writes through to Reminders
 * in the background, so the list never stalls.
 */
export function TodoTile({ style, className }: { style?: CSSProperties; className?: string }) {
  const queryClient = useQueryClient();
  const tabIndex = useTabIndex("todos");
  const query = useQuery({ queryKey: ["todos"], queryFn: fetchTodos });
  const [addOpen, setAddOpen] = useState(false);
  const sync = query.data?.sync;

  // Show only open items (oldest → newest). Completing one marks it done in Reminders
  // and it drops out; the daemon also stops syncing completed reminders, but filter
  // here too so an optimistic toggle disappears instantly.
  const items = (query.data?.todos ?? [])
    .filter((t) => !t.completed)
    .sort((a, b) => a.createdAt - b.createdAt);

  // SSE reconciles every tab, but apply the mutation's own response immediately
  // so the acting tab feels instant rather than waiting for the round-trip echo.
  const mutation = useMutation({
    mutationFn: (action: () => Promise<TodosResponse>) => action(),
    onSuccess: (data) => queryClient.setQueryData<TodosResponse>(["todos"], data),
  });

  return (
    <>
      <GlassCard className={cn("flex min-h-0 flex-col gap-4 p-6", className)} style={style}>
        <TileHeader
          label="To Do"
          icon={<ListTodo className="size-3.5" />}
          trailing={
            <button
              type="button"
              tabIndex={tabIndex}
              onClick={() => setAddOpen(true)}
              aria-label="Add to-do"
              className={`grid size-5 place-items-center rounded-md text-muted-foreground/80 transition-colors hover:bg-foreground/[0.06] hover:text-foreground ${focusRing}`}
            >
              <Plus className="size-3.5" />
            </button>
          }
        />

        <div className="-mr-2 flex min-h-0 flex-1 flex-col overflow-y-auto pr-2">
          {query.isError ? (
            <Empty text="Daemon offline. Retrying…" />
          ) : query.isLoading ? (
            <Skeleton />
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-4">
              <Empty text="Nothing to do" />
              <button
                type="button"
                tabIndex={tabIndex}
                onClick={() => setAddOpen(true)}
                className={`rounded-lg bg-accent/90 px-3 py-1.5 font-medium text-accent-foreground text-sm transition-colors hover:bg-accent ${focusRing}`}
              >
                Add a to-do
              </button>
            </div>
          ) : (
            items.map((todo) => (
              <TodoRow
                key={todo.id}
                todo={todo}
                syncing={sync === "reminders"}
                busy={mutation.isPending}
                onComplete={() => mutation.mutate(() => updateTodo(todo.id, { completed: true }))}
                onRemove={() => mutation.mutate(() => removeTodo(todo.id))}
              />
            ))
          )}
        </div>
        {(sync === "local" || sync === "unavailable") && (
          <p className="text-center text-muted-foreground/60 text-xs">
            {sync === "local"
              ? "Local only: Apple Reminders sync is off"
              : "Local only: Apple Reminders sync is unavailable"}
          </p>
        )}
      </GlassCard>

      {addOpen && (
        <FormModal title="New To-Do" onClose={() => setAddOpen(false)}>
          {/* The dialog stays open after an add so the next item can follow at once. */}
          <AddTodoForm onAdd={(title) => mutation.mutateAsync(() => createTodo(title))} />
        </FormModal>
      )}
    </>
  );
}

/** Add form rendered inside the modal — input + explicit submit button. */
function AddTodoForm({ onAdd }: { onAdd: (title: string) => Promise<unknown> }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed || submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError(null);
    try {
      await onAdd(trimmed);
    } catch (err) {
      submitting.current = false;
      setPending(false);
      // Keep the typed text so the user can retry; say what went wrong.
      setError(err instanceof Error ? err.message : "Could not add the to-do");
      inputRef.current?.focus();
      return;
    }
    submitting.current = false;
    setPending(false);
    // Clear on success only, and keep focus. Text typed while the add ran stays.
    setValue((current) => (current.trim() === trimmed ? "" : current));
    inputRef.current?.focus();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <input
        ref={inputRef}
        data-autofocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="What needs doing?"
        aria-label="To-do title"
        readOnly={pending}
        className={`rounded-lg border border-border bg-foreground/[0.04] px-2.5 py-1.5 text-foreground text-sm placeholder:text-muted-foreground focus-visible:border-accent/40 ${focusRing}`}
      />
      <button
        type="submit"
        aria-disabled={pending || !value.trim()}
        className={`rounded-lg bg-accent/90 px-3 py-2 font-medium text-accent-foreground text-sm transition-colors hover:bg-accent ${focusRing} aria-disabled:opacity-50`}
      >
        {pending ? "Adding…" : "Add"}
      </button>
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
    </form>
  );
}

interface TodoRowProps {
  todo: TodoItem;
  /** Apple Reminders sync is on: only then do spinners and failure dots make sense. */
  syncing: boolean;
  busy: boolean;
  onComplete: () => void;
  onRemove: () => void;
}

function TodoRow({ todo, syncing, busy, onComplete, onRemove }: TodoRowProps) {
  const tabIndex = useTabIndex("todos");
  return (
    <div className="group flex items-center gap-3 border-border border-b py-2.5 last:border-b-0">
      {/* Empty ring that previews a check on hover; clicking marks the to-do done. */}
      <button
        type="button"
        tabIndex={tabIndex}
        onClick={() => {
          if (!busy) onComplete();
        }}
        aria-disabled={busy}
        aria-label="Mark as done"
        className={`grid size-[1.05rem] shrink-0 place-items-center rounded-full border border-muted-foreground/40 text-transparent transition-colors hover:border-accent hover:text-accent/50 focus-visible:text-accent/50 ${focusRing} aria-disabled:opacity-50`}
      >
        <Check className="size-3" strokeWidth={3} aria-hidden />
      </button>

      <span className="min-w-0 flex-1 truncate text-foreground text-sm" title={todo.title}>
        {todo.title}
      </span>

      {syncing && <SyncBadge pending={todo.pending} error={todo.error} />}

      <button
        type="button"
        tabIndex={tabIndex}
        onClick={() => {
          if (!busy) onRemove();
        }}
        aria-disabled={busy}
        aria-label="Delete to-do"
        className={`grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground/70 opacity-0 transition-opacity hover:bg-foreground/[0.06] hover:text-foreground focus-visible:opacity-100 ${focusRing} group-hover:opacity-100 aria-disabled:group-hover:opacity-40 aria-disabled:focus-visible:opacity-40`}
      >
        <X className="size-3" />
      </button>
    </div>
  );
}

/** Quiet sync affordance: a spinner while a change is syncing, an amber dot if it failed. */
function SyncBadge({ pending, error }: { pending?: boolean; error?: boolean }) {
  if (error) {
    return (
      <span
        role="img"
        title="Sync failed. Will retry"
        aria-label="Sync failed"
        className="size-1.5 shrink-0 rounded-full bg-amber-400/80"
      />
    );
  }
  if (pending) {
    return (
      <Loader2
        className="size-3 shrink-0 text-muted-foreground/50 motion-safe:animate-spin"
        aria-label="Syncing"
      />
    );
  }
  return null;
}

/** Quiet, inviting empty/offline state (DESIGN.md §7). */
function Empty({ text }: { text: string }) {
  return <p className="py-6 text-center text-muted-foreground/70 text-sm">{text}</p>;
}

/** Faint placeholder rows while the first snapshot loads. */
function Skeleton() {
  return (
    <div className="flex flex-col">
      {[0, 1, 2].map((n) => (
        <div
          key={n}
          className="flex items-center gap-3 border-border border-b py-2.5 last:border-b-0"
        >
          <span className="size-[1.05rem] shrink-0 rounded-full bg-foreground/[0.07]" />
          <span className="h-3 w-32 rounded bg-foreground/[0.07]" />
        </div>
      ))}
    </div>
  );
}
