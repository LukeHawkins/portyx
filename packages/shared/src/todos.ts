/**
 * To-do contract. To-dos are a fast local list backed by **Apple Reminders**: the
 * daemon owns a flat-JSON cache so adds/toggles are instant, and a background sync
 * mirrors every change into the Reminders app — which carries it to iPhone over
 * iCloud (DECISIONS.md). The UI reads this cache and never blocks on Reminders.
 *
 * `reminderId` links a local item to its Reminders item (absent until the create
 * has synced); `pending`/`error` surface the sync state of the latest local change
 * so the tile can show a subtle "syncing" / "sync failed" affordance.
 */

/** One to-do as the dashboard renders it. */
export interface TodoItem {
  id: string;
  title: string;
  completed: boolean;
  /** Epoch ms the item was created locally — the list's stable sort key. */
  createdAt: number;
  /** Apple Reminders item id once the create has synced; absent while pending. */
  reminderId?: string;
  /** A local change is awaiting write-through to Reminders. */
  pending?: boolean;
  /** The last write-through to Reminders failed (it's retried on the next sync). */
  error?: boolean;
}

/** The to-dos snapshot — the `/api/todos` body and the SSE `todos` payload. */
export interface TodosResponse {
  todos: TodoItem[];
  /**
   * Where to-dos sync. reminders: Apple Reminders sync is on. local: sync is turned off
   * (PORTYX_DISABLE_REMINDERS), so the list is local only. unavailable: Reminders access
   * was denied or failed, so the list is local only for now. The daemon always sets it;
   * the tile shows no "syncing" state unless it is reminders.
   */
  sync?: "reminders" | "local" | "unavailable";
}
