import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TodoItem } from "@shared";
import { defaultConfigDir } from "./config-store";
import { createMutex, type Mutex } from "./mutex";
import type { ReminderRecord } from "./reminders";

/** A validated patch for editing a to-do: completion toggle and/or a rename. */
export interface TodoPatch {
  completed?: boolean;
  title?: string;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * A persisted to-do is trustworthy only if it has the fields the sync engine and
 * UI iterate. A hand-edited or stale-schema `todos.json` entry that's `null`, a
 * string, or missing `id`/`title`/`completed`/`createdAt` is dropped (the daemon
 * still boots) — mirrors `config-store.ts`'s element validation.
 */
function isValidTodo(v: unknown): v is TodoItem {
  if (!isObject(v)) return false;
  if (typeof v.id !== "string" || v.id.length === 0) return false;
  if (typeof v.title !== "string") return false;
  if (typeof v.completed !== "boolean") return false;
  if (typeof v.createdAt !== "number" || !Number.isFinite(v.createdAt)) return false;
  if (v.reminderId !== undefined && typeof v.reminderId !== "string") return false;
  if (v.pending !== undefined && typeof v.pending !== "boolean") return false;
  if (v.error !== undefined && typeof v.error !== "boolean") return false;
  return true;
}

/** Layer a persisted (possibly partial / older-schema) document over an empty list. */
function withDefaults(parsed: unknown): TodoItem[] {
  const todos = isObject(parsed) ? parsed.todos : undefined;
  // Drop malformed elements rather than the whole list: one bad hand-edit
  // shouldn't wipe every to-do, and a `null`/partial entry must never reach a monitor.
  return Array.isArray(todos) ? todos.filter(isValidTodo) : [];
}

/** Sort by creation time so the list order is stable across reads and merges. */
function byCreatedAt(a: TodoItem, b: TodoItem): number {
  return a.createdAt - b.createdAt;
}

/**
 * Disk-backed to-do store — the UI's source of truth and the sync engine's write
 * buffer. The same shape as `ConfigStore`: the parsed list is held in memory after
 * the first read; writes are atomic (temp file + rename) so a crash mid-write can
 * never leave a truncated `todos.json`; a mutex serializes every read-modify-write
 * so two concurrent route calls can't last-writer-wins the document.
 *
 * Persists next to `config.json` (`~/Library/Application Support/portyx/todos.json`)
 * — to-dos can grow unboundedly and churn far more than config, so they get their
 * own file rather than bloating the config document the other monitors re-read.
 */
export class TodoStore {
  private readonly dir: string;
  private readonly file: string;
  private cache: TodoItem[] | null = null;
  private readonly mutate: Mutex = createMutex();

  constructor(dir: string = defaultConfigDir()) {
    this.dir = dir;
    this.file = join(dir, "todos.json");
  }

  /** Read the list, falling back to an empty list if the file is missing or unparseable. */
  async read(): Promise<TodoItem[]> {
    if (this.cache) return this.cache;
    try {
      const raw = await readFile(this.file, "utf8");
      this.cache = withDefaults(JSON.parse(raw));
    } catch {
      this.cache = [];
    }
    return this.cache;
  }

  /** Persist the list atomically and refresh the cache. */
  private async write(todos: TodoItem[]): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const tmp = `${this.file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await writeFile(tmp, `${JSON.stringify({ todos }, null, 2)}\n`, "utf8");
    await rename(tmp, this.file);
    this.cache = todos;
  }

  /** Add a to-do (server-assigned id), marked `pending` until its create syncs to Reminders. */
  add(title: string): Promise<{ todos: TodoItem[]; item: TodoItem }> {
    return this.mutate(async () => {
      const current = await this.read();
      const item: TodoItem = {
        id: randomUUID(),
        title,
        completed: false,
        createdAt: Date.now(),
        pending: true,
      };
      const todos = [...current, item].sort(byCreatedAt);
      await this.write(todos);
      return { todos, item };
    });
  }

  /**
   * Apply a patch (toggle and/or rename) to a to-do by id, marking it `pending`
   * (and clearing any prior `error`) so the sync engine writes it through. Returns
   * the new list, or `null` if no to-do has that id (a 404 at the route).
   */
  update(id: string, patch: TodoPatch): Promise<TodoItem[] | null> {
    return this.mutate(async () => {
      const current = await this.read();
      if (!current.some((t) => t.id === id)) return null;
      const todos = current.map((t) =>
        t.id === id
          ? {
              ...t,
              ...(patch.completed !== undefined ? { completed: patch.completed } : {}),
              ...(patch.title !== undefined ? { title: patch.title } : {}),
              pending: true,
              error: false,
            }
          : t,
      );
      await this.write(todos);
      return todos;
    });
  }

  /** Remove a to-do by id. Returns the new list, or `null` if none matched (a 404). */
  remove(id: string): Promise<TodoItem[] | null> {
    return this.mutate(async () => {
      const current = await this.read();
      const todos = current.filter((t) => t.id !== id);
      if (todos.length === current.length) return null;
      await this.write(todos);
      return todos;
    });
  }

  /** Look up a single to-do by id — `undefined` if none matches. */
  async find(id: string): Promise<TodoItem | undefined> {
    return (await this.read()).find((t) => t.id === id);
  }

  /**
   * Link a to-do to its Reminders item once its create synced (clearing any
   * `error`). Deliberately leaves `pending` set — only `markSynced` clears it, and
   * only if no newer edit arrived during the (slow) create. Keeping `pending` here
   * means an edit made mid-create isn't stranded: it's retried on the next sweep.
   */
  attachReminderId(id: string, reminderId: string): Promise<TodoItem[]> {
    return this.mutate(async () => {
      const current = await this.read();
      const todos = current.map((t) => (t.id === id ? { ...t, reminderId, error: false } : t));
      await this.write(todos);
      return todos;
    });
  }

  /**
   * Mark a to-do's change as written-through — but only if it still holds exactly
   * what was synced (`synced`). If a newer local edit landed during the (seconds-long)
   * write-through, the item stays `pending` so the next sync picks up the newer
   * value rather than stranding it behind a stale "synced" flag.
   */
  markSynced(id: string, synced: { title: string; completed: boolean }): Promise<TodoItem[]> {
    return this.mutate(async () => {
      const current = await this.read();
      const target = current.find((t) => t.id === id);
      if (!target || target.title !== synced.title || target.completed !== synced.completed) {
        return current;
      }
      if (!target.pending && !target.error) return current;
      const todos = current.map((t) => (t.id === id ? { ...t, pending: false, error: false } : t));
      await this.write(todos);
      return todos;
    });
  }

  /** Flag a to-do whose write-through to Reminders failed (stays `pending` for retry). */
  markError(id: string): Promise<TodoItem[]> {
    return this.mutate(async () => {
      const current = await this.read();
      if (!current.some((t) => t.id === id)) return current;
      const todos = current.map((t) => (t.id === id ? { ...t, pending: true, error: true } : t));
      await this.write(todos);
      return todos;
    });
  }

  /**
   * Merge a pulled Reminders snapshot into the local list. Reminders is
   * authoritative for the `title`/`completed` of items already linked to it, but
   * an item with an in-flight local change (`pending`) is shielded so a poll can't
   * clobber it before its write-through lands. Items linked to a reminder that has
   * vanished are dropped (deleted elsewhere); reminders with no local item are
   * adopted (created on another device). Local-only items not yet linked (a create
   * still syncing) are left untouched. Returns the new list and whether anything
   * changed (so the engine only republishes on a real delta).
   */
  reconcile(pulled: readonly ReminderRecord[]): Promise<{ todos: TodoItem[]; changed: boolean }> {
    return this.mutate(async () => {
      const current = await this.read();
      const byReminderId = new Map(pulled.map((r) => [r.id, r]));
      const matched = new Set<string>();
      const next: TodoItem[] = [];
      let changed = false;

      for (const item of current) {
        if (item.reminderId === undefined) {
          next.push(item); // local-only (create still syncing) — leave alone
          continue;
        }
        const remote = byReminderId.get(item.reminderId);
        if (remote) {
          matched.add(item.reminderId);
          if (item.pending) {
            next.push(item); // in-flight local change — don't let the poll clobber it
          } else if (item.title !== remote.title || item.completed !== remote.completed) {
            changed = true;
            next.push({ ...item, title: remote.title, completed: remote.completed });
          } else {
            next.push(item);
          }
        } else if (item.pending) {
          next.push(item); // mid-flight (e.g. a delete we just issued) — keep until it settles
        } else {
          changed = true; // mapped reminder gone → deleted elsewhere → drop locally
        }
      }

      for (const remote of pulled) {
        if (matched.has(remote.id)) continue;
        changed = true; // created on another device → adopt it
        next.push({
          id: randomUUID(),
          title: remote.title,
          completed: remote.completed,
          createdAt: Date.now(),
          reminderId: remote.id,
        });
      }

      if (!changed) return { todos: current, changed: false };
      next.sort(byCreatedAt);
      await this.write(next);
      return { todos: next, changed: true };
    });
  }
}
