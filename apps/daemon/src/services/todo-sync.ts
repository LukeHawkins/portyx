import type { TodoItem, TodosResponse } from "@shared";
import type { EventBus } from "./event-bus";
import { createMutex, type Mutex } from "./mutex";
import { PollLoop } from "./poll-loop";
import {
  defaultProbes,
  type ReminderRecord,
  type RemindersProbes,
  remindersDisabled,
} from "./reminders";
import type { TodoPatch, TodoStore } from "./todo-store";

/** Consecutive Reminders failures before the sync mode turns to "unavailable". */
const FAILURES_BEFORE_UNAVAILABLE = 3;

/**
 * An error that proves macOS refused Reminders access (no need to wait for repeats).
 * Only the real Apple-event denial matches: error -1743 or "Not authorized to send
 * Apple events". A generic "not allowed" (for example a file write error) does not.
 */
function isAccessDenied(err: unknown): boolean {
  const text = err instanceof Error ? err.message : "";
  return /-1743|not authori[sz]ed to send apple events/i.test(text);
}

/** Reminders changes rarely and is slow to query, so poll it gently (vs the 2–5s hot loops). */
const DEFAULT_POLL_MS = 60_000;

export interface TodoSyncOptions {
  /** Native Reminders surface — defaulted to the real `osascript` one; tests inject a fake. */
  probes?: RemindersProbes;
  /** The Reminders list to sync; omitted = the account's default list. */
  listName?: string;
  /** Poll interval (ms) for pulling external changes. */
  intervalMs?: number;
}

/**
 * The to-do sync engine — a cache-first bridge between the local `TodoStore` and
 * the macOS Reminders app. Every mutation (add/toggle/edit/remove) lands in the
 * store first and publishes immediately over SSE, so the UI is instant; the change
 * is then written through to Reminders on a single serialized queue, and a gentle
 * poll pulls back external changes (edits/completions made on iPhone) to reconcile.
 *
 * One mutex serializes ALL `osascript` work — every write-through AND the poll — so
 * the (slow, not-reentrant-friendly) scripting bridge is never hit concurrently and
 * a poll can never interleave with an in-flight write and clobber it. Write-throughs
 * are fire-and-forget from the route's view: a failure flags the item (`error`, kept
 * `pending`) and is retried on the next poll sweep — it never rejects into the
 * request or crashes the daemon. Constructed inert (no timers, no spawn); `start()`
 * begins the poll loop. See ARCHITECTURE.md / DECISIONS.md.
 */
export class TodoSync {
  private readonly store: TodoStore;
  private readonly bus: EventBus;
  private readonly probes: RemindersProbes;
  private readonly listName?: string;
  private readonly intervalMs: number;
  private readonly loop: PollLoop;
  // Serializes every osascript-touching op (write-throughs + the poll/reconcile).
  private readonly remote: Mutex = createMutex();
  // Reminders health, from the last calls. Starts optimistic; the first pull settles it.
  private failures = 0;
  private denied = false;

  constructor(store: TodoStore, bus: EventBus, options: TodoSyncOptions = {}) {
    this.store = store;
    this.bus = bus;
    this.probes = options.probes ?? defaultProbes;
    this.listName = options.listName;
    this.intervalMs = options.intervalMs ?? DEFAULT_POLL_MS;
    this.loop = new PollLoop({
      tick: () => this.remote(() => this.pull()),
      intervalMs: () => this.intervalMs,
    });
  }

  /** The current snapshot — what a fresh GET / SSE-connect is given (a cached store read). */
  async snapshot(): Promise<TodosResponse> {
    return { todos: await this.store.read(), sync: this.syncMode() };
  }

  /** local: Reminders is turned off. unavailable: denied or failing. reminders: working. */
  syncMode(): NonNullable<TodosResponse["sync"]> {
    if (remindersDisabled()) return "local";
    if (this.denied || this.failures >= FAILURES_BEFORE_UNAVAILABLE) return "unavailable";
    return "reminders";
  }

  /** Record one Reminders call result. Publishes a fresh snapshot when the mode changes. */
  private async noteRemote(err?: unknown): Promise<void> {
    const before = this.syncMode();
    if (err === undefined) {
      this.failures = 0;
      this.denied = false;
    } else {
      this.failures++;
      if (isAccessDenied(err)) this.denied = true;
    }
    if (this.syncMode() !== before) this.publish(await this.store.read());
  }

  /** Begin the poll loop (immediate first pull). Idempotent; cycles never overlap. */
  start(): void {
    // PORTYX_DISABLE_REMINDERS=1: no poll loop, so no Reminders call is ever made.
    if (remindersDisabled()) return;
    this.loop.start();
  }

  /** Stop the poll loop. Write-throughs already queued still run to completion. */
  stop(): void {
    this.loop.stop();
  }

  /** Add a to-do: optimistic local insert + SSE, then queue the create to Reminders. */
  async add(title: string): Promise<TodosResponse> {
    const { todos, item } = await this.store.add(title);
    this.publish(todos);
    this.queueSync(item.id);
    return { todos, sync: this.syncMode() };
  }

  /** Toggle/edit a to-do: optimistic local update + SSE, then queue the write-through. */
  async update(id: string, patch: TodoPatch): Promise<TodosResponse | null> {
    const todos = await this.store.update(id, patch);
    if (!todos) return null;
    this.publish(todos);
    this.queueSync(id);
    return { todos, sync: this.syncMode() };
  }

  /** Remove a to-do: optimistic local delete + SSE, then queue the delete to Reminders. */
  async remove(id: string): Promise<TodosResponse | null> {
    const existing = await this.store.find(id);
    if (!existing) return null;
    const todos = await this.store.remove(id);
    if (!todos) return null;
    this.publish(todos);
    if (existing.reminderId) this.queueDelete(existing.reminderId);
    return { todos, sync: this.syncMode() };
  }

  /** Force an immediate pull from Reminders (the `POST /refresh` route), then snapshot. */
  async refresh(): Promise<TodosResponse> {
    if (remindersDisabled()) return this.snapshot();
    await this.remote(() => this.pull());
    return this.snapshot();
  }

  private publish(todos: TodoItem[]): void {
    this.bus.publish({ type: "todos", data: { todos, sync: this.syncMode() } });
  }

  /** Enqueue a single item's current state to be written through to Reminders. */
  private queueSync(id: string): void {
    if (remindersDisabled()) {
      void this.settleLocally(id);
      return;
    }
    void this.remote(() => this.syncItem(id));
  }

  /** Enqueue a Reminders delete by id (the local item is already gone). */
  private queueDelete(reminderId: string): void {
    if (remindersDisabled()) return;
    void this.remote(async () => {
      try {
        await this.probes.remove(reminderId);
      } catch {
        // Left in Reminders → the next poll re-adopts it locally (self-healing).
      }
    });
  }

  /**
   * Reminders is disabled: the local `todos.json` is the only store. A change to an
   * already-linked to-do is "synced" as soon as it is saved (clears `pending`); a
   * to-do with no `reminderId` stays `pending` so it reaches Reminders later.
   */
  private async settleLocally(id: string): Promise<void> {
    try {
      const item = await this.store.find(id);
      if (!item) return;
      // A to-do that never reached Reminders stays pending, so a normal daemon still
      // pushes it later. Only an item already linked to Reminders is settled locally.
      if (item.reminderId === undefined) return;
      this.publish(
        await this.store.markSynced(id, { title: item.title, completed: item.completed }),
      );
    } catch {
      // A local store failure must never reject into the void.
    }
  }

  /** Reconcile one item's current local state to Reminders (runs on the serialized queue). */
  private async syncItem(id: string): Promise<void> {
    const item = await this.store.find(id);
    if (!item) return; // removed meanwhile — queueDelete handles the remote side
    const { title, completed } = item;
    // Only a Reminders (probe) error counts as a Reminders failure. A local store
    // write error must not mark Reminders as down.
    let remote = true;
    try {
      if (item.reminderId === undefined) {
        const reminderId = await this.probes.create(title, this.listName);
        remote = false;
        await this.store.attachReminderId(id, reminderId);
        remote = true;
        if (completed) await this.probes.setCompleted(reminderId, true);
      } else {
        await this.probes.setCompleted(item.reminderId, completed);
        await this.probes.setTitle(item.reminderId, title);
      }
      remote = false;
      const synced = await this.store.markSynced(id, { title, completed });
      await this.noteRemote();
      this.publish(synced);
      // If a concurrent edit landed mid-sync, markSynced conservatively leaves
      // pending set. Re-queue immediately so the edit syncs without waiting 60 s.
      if (synced.some((t) => t.id === id && t.pending)) this.queueSync(id);
    } catch (err) {
      if (remote) await this.noteRemote(err);
      this.publish(await this.store.markError(id));
    }
  }

  /** Pull the list from Reminders, reconcile, and re-attempt any still-pending items. */
  private async pull(): Promise<void> {
    let records: ReminderRecord[];
    try {
      records = await this.probes.list(this.listName);
    } catch (err) {
      // Bridge unavailable / TCC-denied: keep the local cache as-is, and tell the tile.
      await this.noteRemote(err);
      return;
    }
    await this.noteRemote();
    const { todos, changed } = await this.store.reconcile(records);
    if (changed) this.publish(todos);
    // Self-healing retry: anything still awaiting a write-through gets re-queued.
    for (const item of todos) {
      if (item.pending) this.queueSync(item.id);
    }
  }
}
