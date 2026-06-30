import type { TodoItem, TodosResponse } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GlassCard, TileHeader } from "@web/components/ui/glass-card";
import { createTodo, fetchTodos, removeTodo, updateTodo } from "@web/lib/api";
import { Check, ListTodo, Loader2, Plus, X } from "lucide-react";
import { type CSSProperties, type FormEvent, useState } from "react";

/**
 * The to-do rail (top of the left column): a low-friction list synced with Apple
 * Reminders (and so with iPhone over iCloud — DECISIONS.md). Type-and-Enter to add;
 * click the circle to complete; hover to delete. Open items lead; completed sink to
 * the bottom and dim/strike. A faint spinner marks an item still syncing to
 * Reminders; a small amber dot marks one whose last sync failed (it retries on its
 * own). Fed live over SSE — every change lands in the daemon's local cache instantly
 * and writes through to Reminders in the background, so the list never stalls.
 */
export function TodoTile({ style }: { style?: CSSProperties }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["todos"], queryFn: fetchTodos });
  const todos = query.data?.todos ?? [];
  const open = todos.filter((t) => !t.completed).length;

  // SSE reconciles every tab, but apply the mutation's own response immediately
  // so the acting tab feels instant rather than waiting for the round-trip echo.
  const mutation = useMutation({
    mutationFn: (action: () => Promise<TodosResponse>) => action(),
    onSuccess: (data) => queryClient.setQueryData<TodosResponse>(["todos"], data),
  });

  // Open items first (oldest → newest), completed ones sink to the bottom.
  const ordered = [...todos].sort((a, b) =>
    a.completed === b.completed ? a.createdAt - b.createdAt : a.completed ? 1 : -1,
  );

  return (
    <GlassCard className="flex min-h-0 flex-col gap-4 p-6" style={style}>
      <TileHeader
        label="To Do"
        icon={<ListTodo className="size-3.5" />}
        trailing={open > 0 ? `${open} open` : "all clear"}
      />

      <AddTodo
        busy={mutation.isPending}
        onAdd={(title) => mutation.mutate(() => createTodo(title))}
      />

      <div className="-mr-2 flex min-h-0 flex-1 flex-col overflow-y-auto pr-2">
        {query.isError ? (
          <Empty text="Daemon offline — retrying" />
        ) : query.isLoading ? (
          <Skeleton />
        ) : todos.length === 0 ? (
          <Empty text="Nothing to do — add one" />
        ) : (
          ordered.map((todo) => (
            <TodoRow
              key={todo.id}
              todo={todo}
              busy={mutation.isPending}
              onToggle={() =>
                mutation.mutate(() => updateTodo(todo.id, { completed: !todo.completed }))
              }
              onRemove={() => mutation.mutate(() => removeTodo(todo.id))}
            />
          ))
        )}
      </div>
    </GlassCard>
  );
}

/** Always-visible add field: type a to-do and press Enter (the lowest-friction path). */
function AddTodo({ busy, onAdd }: { busy: boolean; onAdd: (title: string) => void }) {
  const [value, setValue] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    onAdd(trimmed);
    setValue("");
  }

  return (
    <form
      onSubmit={submit}
      className="flex items-center gap-2.5 border-border border-b pb-3 transition-colors focus-within:border-accent/40"
    >
      <Plus className="size-3.5 shrink-0 text-muted-foreground/70" />
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        disabled={busy}
        placeholder="Add a to-do"
        aria-label="Add a to-do"
        className="min-w-0 flex-1 bg-transparent text-foreground text-sm placeholder:text-muted-foreground/70 focus-visible:outline-none"
      />
    </form>
  );
}

interface TodoRowProps {
  todo: TodoItem;
  busy: boolean;
  onToggle: () => void;
  onRemove: () => void;
}

function TodoRow({ todo, busy, onToggle, onRemove }: TodoRowProps) {
  return (
    <div className="group flex items-center gap-3 border-border border-b py-2.5 last:border-b-0">
      <Checkbox completed={todo.completed} busy={busy} onToggle={onToggle} />

      <span
        className={`min-w-0 flex-1 truncate text-sm ${
          todo.completed ? "text-muted-foreground line-through" : "text-foreground"
        }`}
        title={todo.title}
      >
        {todo.title}
      </span>

      <SyncBadge pending={todo.pending} error={todo.error} />

      <button
        type="button"
        onClick={onRemove}
        disabled={busy}
        aria-label="Delete to-do"
        className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground/70 opacity-0 transition-opacity hover:bg-foreground/[0.06] hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-40 group-hover:opacity-100"
      >
        <X className="size-3" />
      </button>
    </div>
  );
}

/** The accent-lit completion circle (fills with a check when done), or an empty ring. */
function Checkbox({
  completed,
  busy,
  onToggle,
}: {
  completed: boolean;
  busy: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={busy}
      aria-pressed={completed}
      aria-label={completed ? "Mark as not done" : "Mark as done"}
      className={
        completed
          ? "grid size-[1.05rem] shrink-0 place-items-center rounded-full bg-accent text-accent-foreground shadow-[0_0_8px_-1px_var(--accent)] transition-colors disabled:opacity-50"
          : "grid size-[1.05rem] shrink-0 place-items-center rounded-full border border-muted-foreground/40 text-transparent transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50"
      }
    >
      <Check className="size-3" strokeWidth={3} aria-hidden />
    </button>
  );
}

/** Quiet sync affordance: a spinner while a change is syncing, an amber dot if it failed. */
function SyncBadge({ pending, error }: { pending?: boolean; error?: boolean }) {
  if (error) {
    return (
      <span
        role="img"
        title="Sync failed — will retry"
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
