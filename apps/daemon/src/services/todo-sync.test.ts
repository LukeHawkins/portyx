import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventBus } from "./event-bus";
import { defaultProbes, type ReminderRecord, type RemindersProbes } from "./reminders";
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

test("PORTYX_DISABLE_REMINDERS=1 stops every osascript call and keeps to-dos local", async () => {
  const prev = process.env.PORTYX_DISABLE_REMINDERS;
  process.env.PORTYX_DISABLE_REMINDERS = "1";
  const spawn = spyOn(Bun, "spawn");
  try {
    // Real (osascript-backed) probes on purpose: the flag must hold without any fake.
    const real = new TodoSync(store, new EventBus(), { probes: defaultProbes, intervalMs: 10 });
    real.start();
    const added = await real.add("local only");
    const id = added.todos[0]?.id as string;
    await real.update(id, { title: "renamed", completed: false });
    await real.refresh();
    await real.remove(id);
    await real.add("second");
    await real.refresh();
    await Bun.sleep(50); // would be several poll ticks at 10 ms
    real.stop();
    expect(spawn).not.toHaveBeenCalled();
    // The probes themselves refuse too, as the last line of defence.
    await expect(defaultProbes.list()).rejects.toThrow(/disabled/);
    expect(spawn).not.toHaveBeenCalled();
    // Local to-dos work. A to-do with no reminderId stays pending (it must still reach
    // Reminders when a normal daemon runs), and nothing is errored.
    const todos = await store.read();
    expect(todos.map((t) => t.title)).toEqual(["second"]);
    expect(todos[0]?.pending).toBe(true);
    expect(todos[0]?.error).toBeFalsy();
  } finally {
    spawn.mockRestore();
    if (prev === undefined) delete process.env.PORTYX_DISABLE_REMINDERS;
    else process.env.PORTYX_DISABLE_REMINDERS = prev;
  }
});

test("with Reminders disabled, an already-linked to-do settles locally on edit", async () => {
  await sync.add("linked");
  await sync.refresh(); // normal mode: syncs, gets a reminderId
  const id = (await store.read())[0]?.id as string;
  expect((await store.read())[0]?.reminderId).toBeDefined();

  const prev = process.env.PORTYX_DISABLE_REMINDERS;
  process.env.PORTYX_DISABLE_REMINDERS = "1";
  try {
    await sync.update(id, { title: "linked 2" });
    await Bun.sleep(20);
    expect((await store.read())[0]?.pending).toBe(false);
  } finally {
    if (prev === undefined) delete process.env.PORTYX_DISABLE_REMINDERS;
    else process.env.PORTYX_DISABLE_REMINDERS = prev;
  }
});

// ─── sync mode ────────────────────────────────────────────────────────────────

test("sync mode is reminders when sync works", async () => {
  await sync.add("a");
  const snap = await sync.refresh();
  expect(snap.sync).toBe("reminders");
});

test("sync mode is local when Reminders is disabled", async () => {
  const prev = process.env.PORTYX_DISABLE_REMINDERS;
  process.env.PORTYX_DISABLE_REMINDERS = "1";
  try {
    expect((await sync.snapshot()).sync).toBe("local");
    expect((await sync.add("x")).sync).toBe("local");
  } finally {
    if (prev === undefined) delete process.env.PORTYX_DISABLE_REMINDERS;
    else process.env.PORTYX_DISABLE_REMINDERS = prev;
  }
});

test("sync mode is unavailable at once on a not-authorised error", async () => {
  fake.list = async () => {
    throw new Error("Not authorised to send Apple events to Reminders. (-1743)");
  };
  const snap = await sync.refresh();
  expect(snap.sync).toBe("unavailable");
});

test("a generic 'not allowed' error is not a Reminders access denial", async () => {
  fake.list = async () => {
    throw new Error("Operation not allowed here");
  };
  expect((await sync.refresh()).sync).toBe("reminders");
});

test("a local store write error does not count as a Reminders failure", async () => {
  const spy = spyOn(store, "markSynced").mockRejectedValue(new Error("write not allowed"));
  try {
    await sync.add("a");
    for (let i = 0; i < 5; i++) {
      await sync.refresh();
      await Bun.sleep(20);
    }
    expect(spy).toHaveBeenCalled();
  } finally {
    spy.mockRestore();
  }
  expect((await sync.snapshot()).sync).toBe("reminders");
});

test("sync mode turns unavailable after repeated failures, and recovers", async () => {
  const realList = fake.list.bind(fake);
  fake.list = async () => {
    throw new Error("timeout");
  };
  expect((await sync.refresh()).sync).toBe("reminders");
  expect((await sync.refresh()).sync).toBe("reminders");
  expect((await sync.refresh()).sync).toBe("unavailable");
  fake.list = realList;
  expect((await sync.refresh()).sync).toBe("reminders");
});

test("an unsynced to-do still syncs once Reminders works again", async () => {
  fake.failCreate = true;
  await sync.add("later");
  await sync.refresh();
  expect((await store.read())[0]?.reminderId).toBeUndefined();
  fake.failCreate = false;
  await sync.refresh();
  await sync.refresh();
  expect((await store.read())[0]?.reminderId).toBeDefined();
});
