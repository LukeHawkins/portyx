import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventBus } from "./event-bus";
import type { ReminderRecord, RemindersProbes } from "./reminders";
import { TodoStore } from "./todo-store";
import { TodoSync } from "./todo-sync";

/**
 * A stateful in-memory stand-in for the Reminders app: create/list/complete/
 * title/remove stay mutually consistent, and call counts are recorded. Lets the
 * engine run with no `osascript`, no Reminders app, and no spawn.
 */
class FakeReminders implements RemindersProbes {
  private items = new Map<string, { title: string; completed: boolean }>();
  private seq = 0;
  calls = { list: 0, create: 0, setCompleted: 0, setTitle: 0, remove: 0 };
  failCreate = false;

  /** Simulate a reminder created on another device (e.g. iPhone). */
  inject(title: string, completed = false): string {
    const id = `x-apple-reminder://ext-${++this.seq}`;
    this.items.set(id, { title, completed });
    return id;
  }

  /** Every reminder, completed or not — for test assertions. */
  all(): ReminderRecord[] {
    return [...this.items].map(([id, v]) => ({ id, title: v.title, completed: v.completed }));
  }

  async list(): Promise<ReminderRecord[]> {
    this.calls.list++;
    // Mirror the real bridge: only incomplete reminders are pulled.
    return this.all().filter((r) => !r.completed);
  }
  async create(title: string): Promise<string> {
    this.calls.create++;
    if (this.failCreate) throw new Error("create failed");
    const id = `x-apple-reminder://r-${++this.seq}`;
    this.items.set(id, { title, completed: false });
    return id;
  }
  async setCompleted(id: string, completed: boolean): Promise<void> {
    this.calls.setCompleted++;
    const it = this.items.get(id);
    if (it) it.completed = completed;
  }
  async setTitle(id: string, title: string): Promise<void> {
    this.calls.setTitle++;
    const it = this.items.get(id);
    if (it) it.title = title;
  }
  async remove(id: string): Promise<void> {
    this.calls.remove++;
    this.items.delete(id);
  }
}

let dir: string;
let store: TodoStore;
let fake: FakeReminders;
let sync: TodoSync;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-todosync-"));
  store = new TodoStore(dir);
  fake = new FakeReminders();
  // Never start() — the poll loop is driven explicitly via refresh() in tests.
  sync = new TodoSync(store, new EventBus(), { probes: fake });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

// refresh() enqueues a pull on the same serialized queue as every write-through,
// so awaiting it flushes all previously-queued background ops (FIFO) — the test's
// drain barrier.

test("add() writes the new to-do through to Reminders and links it", async () => {
  await sync.add("Buy milk");
  await sync.refresh();

  expect(fake.calls.create).toBe(1);
  expect(fake.all().some((r) => r.title === "Buy milk")).toBe(true);

  const item = (await store.read()).find((t) => t.title === "Buy milk");
  expect(item?.reminderId).toBeDefined();
  expect(item?.pending).toBe(false);
  expect(item?.error).toBe(false);
});

test("completing an item marks it done in Reminders and drops it from the active list", async () => {
  await sync.add("task");
  await sync.refresh();
  const before = (await store.read()).find((t) => t.title === "task");
  const reminderId = before?.reminderId as string;

  await sync.update(before?.id as string, { completed: true });
  await sync.refresh();

  // Marked done remotely (kept in Reminders, just completed)…
  expect(fake.all().find((r) => r.id === reminderId)?.completed).toBe(true);
  // …and the incomplete-only pull drops it from the local active list.
  expect((await store.read()).some((t) => t.id === before?.id)).toBe(false);
});

test("update() writes a rename through to Reminders", async () => {
  await sync.add("old");
  await sync.refresh();
  const id = (await store.read()).find((t) => t.title === "old")?.id as string;

  await sync.update(id, { title: "new" });
  await sync.refresh();

  const remote = fake.all().find((r) => r.title === "new");
  expect(remote).toBeDefined();
});

test("remove() deletes from Reminders and locally", async () => {
  await sync.add("task");
  await sync.refresh();
  const item = (await store.read()).find((t) => t.title === "task");

  await sync.remove(item?.id as string);
  await sync.refresh();

  expect(fake.calls.remove).toBe(1);
  expect(fake.all().some((r) => r.id === item?.reminderId)).toBe(false);
  expect((await store.read()).some((t) => t.id === item?.id)).toBe(false);
});

test("update()/remove() of an unknown id resolve to null", async () => {
  expect(await sync.update("nope", { completed: true })).toBeNull();
  expect(await sync.remove("nope")).toBeNull();
});

test("refresh() adopts a reminder created on another device", async () => {
  fake.inject("From phone", false);
  await sync.refresh();
  expect((await store.read()).some((t) => t.title === "From phone")).toBe(true);
});

test("a failed write-through flags the item (error, still pending) and creates nothing remote", async () => {
  fake.failCreate = true;
  await sync.add("doomed");
  await sync.refresh();

  const item = (await store.read()).find((t) => t.title === "doomed");
  expect(item?.error).toBe(true);
  expect(item?.pending).toBe(true);
  expect(item?.reminderId).toBeUndefined();
  expect(fake.all().some((r) => r.title === "doomed")).toBe(false);
});

test("snapshot() reflects the persisted store without any poll", async () => {
  await sync.add("persisted");
  // A fresh engine over the same dir sees it immediately (no start(), no pull).
  const fresh = new TodoSync(new TodoStore(dir), new EventBus(), { probes: new FakeReminders() });
  expect((await fresh.snapshot()).todos.some((t) => t.title === "persisted")).toBe(true);
});
