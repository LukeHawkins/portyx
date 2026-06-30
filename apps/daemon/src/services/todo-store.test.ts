import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TodoStore } from "./todo-store";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-todos-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("read() returns an empty list when no file exists", async () => {
  expect(await new TodoStore(dir).read()).toEqual([]);
});

test("add() appends a pending, server-id'd item and round-trips through disk", async () => {
  const store = new TodoStore(dir);
  const { item } = await store.add("Buy milk");
  expect(item.title).toBe("Buy milk");
  expect(item.completed).toBe(false);
  expect(item.pending).toBe(true);
  expect(item.reminderId).toBeUndefined();
  expect(typeof item.id).toBe("string");

  // A fresh store reads it back from disk (no shared in-memory cache).
  const reread = await new TodoStore(dir).read();
  expect(reread).toHaveLength(1);
  expect(reread[0]?.title).toBe("Buy milk");

  const raw = await readFile(join(dir, "todos.json"), "utf8");
  expect(raw.endsWith("\n")).toBe(true);
});

test("update() toggles completion, marks pending, and clears a prior error", async () => {
  const store = new TodoStore(dir);
  const { item } = await store.add("task");
  await store.markError(item.id); // pretend a previous sync failed

  const todos = await store.update(item.id, { completed: true });
  const updated = todos?.find((t) => t.id === item.id);
  expect(updated?.completed).toBe(true);
  expect(updated?.pending).toBe(true);
  expect(updated?.error).toBe(false);
});

test("update() can rename, and returns null for an unknown id", async () => {
  const store = new TodoStore(dir);
  const { item } = await store.add("old");
  const todos = await store.update(item.id, { title: "new" });
  expect(todos?.find((t) => t.id === item.id)?.title).toBe("new");
  expect(await store.update("nope", { completed: true })).toBeNull();
});

test("remove() drops the item, and returns null when none matched", async () => {
  const store = new TodoStore(dir);
  const { item } = await store.add("task");
  expect(await store.remove(item.id)).toEqual([]);
  expect(await store.remove(item.id)).toBeNull();
});

test("attachReminderId() links the item and clears error but leaves pending", async () => {
  const store = new TodoStore(dir);
  const { item } = await store.add("task");
  await store.markError(item.id);
  const todos = await store.attachReminderId(item.id, "x-apple-reminder://r1");
  const linked = todos.find((t) => t.id === item.id);
  expect(linked?.reminderId).toBe("x-apple-reminder://r1");
  expect(linked?.error).toBe(false);
  expect(linked?.pending).toBe(true); // only markSynced clears pending
});

test("markSynced() clears the flags when the item still holds what was written", async () => {
  const store = new TodoStore(dir);
  const { item } = await store.add("task");
  const todos = await store.markSynced(item.id, { title: "task", completed: false });
  const synced = todos.find((t) => t.id === item.id);
  expect(synced?.pending).toBe(false);
  expect(synced?.error).toBe(false);
});

test("markSynced() leaves pending when a newer edit landed during the write-through", async () => {
  const store = new TodoStore(dir);
  const { item } = await store.add("task");
  // Simulate a write-through that started for "task" but the user has since edited.
  await store.update(item.id, { title: "task-edited" });
  const todos = await store.markSynced(item.id, { title: "task", completed: false });
  const item2 = todos.find((t) => t.id === item.id);
  expect(item2?.title).toBe("task-edited");
  expect(item2?.pending).toBe(true);
});

test("markError() flags the item but keeps it pending for retry", async () => {
  const store = new TodoStore(dir);
  const { item } = await store.add("task");
  const todos = await store.markError(item.id);
  const flagged = todos.find((t) => t.id === item.id);
  expect(flagged?.error).toBe(true);
  expect(flagged?.pending).toBe(true);
});

test("withDefaults drops malformed persisted entries but keeps the good ones", async () => {
  await writeFile(
    join(dir, "todos.json"),
    JSON.stringify({
      todos: [
        { id: "a", title: "keep", completed: false, createdAt: 1 },
        null,
        "nope",
        { id: "b", title: "no createdAt", completed: false }, // missing createdAt
        { id: "", title: "blank id", completed: false, createdAt: 2 }, // empty id
        { id: "c", title: 5, completed: false, createdAt: 3 }, // non-string title
      ],
    }),
    "utf8",
  );
  const todos = await new TodoStore(dir).read();
  expect(todos.map((t) => t.id)).toEqual(["a"]);
});

// --- reconcile (the two-way merge) -----------------------------------------

/** Seed a store with one item fully synced to `reminderId` (linked and not pending). */
async function seedLinked(store: TodoStore, title: string, reminderId: string) {
  const { item } = await store.add(title);
  await store.attachReminderId(item.id, reminderId);
  await store.markSynced(item.id, { title, completed: false });
  return item.id;
}

test("reconcile() adopts reminders created on another device", async () => {
  const store = new TodoStore(dir);
  const { todos, changed } = await store.reconcile([
    { id: "x-apple-reminder://r1", title: "From phone", completed: false },
  ]);
  expect(changed).toBe(true);
  expect(todos).toHaveLength(1);
  expect(todos[0]).toMatchObject({
    title: "From phone",
    completed: false,
    reminderId: "x-apple-reminder://r1",
  });
});

test("reconcile() lets Reminders win for the title/completed of a linked item", async () => {
  const store = new TodoStore(dir);
  const id = await seedLinked(store, "old", "x-apple-reminder://r1");
  const { todos, changed } = await store.reconcile([
    { id: "x-apple-reminder://r1", title: "new", completed: true },
  ]);
  expect(changed).toBe(true);
  const item = todos.find((t) => t.id === id);
  expect(item?.title).toBe("new");
  expect(item?.completed).toBe(true);
});

test("reconcile() drops a linked item whose reminder has vanished", async () => {
  const store = new TodoStore(dir);
  await seedLinked(store, "gone", "x-apple-reminder://r1");
  const { todos, changed } = await store.reconcile([]);
  expect(changed).toBe(true);
  expect(todos).toEqual([]);
});

test("reconcile() shields an in-flight (pending) local change from being clobbered", async () => {
  const store = new TodoStore(dir);
  const id = await seedLinked(store, "local", "x-apple-reminder://r1");
  await store.update(id, { title: "local-edit" }); // now pending

  const { todos, changed } = await store.reconcile([
    { id: "x-apple-reminder://r1", title: "remote", completed: true },
  ]);
  expect(changed).toBe(false);
  const item = todos.find((t) => t.id === id);
  expect(item?.title).toBe("local-edit");
  expect(item?.pending).toBe(true);
});

test("reconcile() shields a pending item even when its reminder has vanished", async () => {
  const store = new TodoStore(dir);
  const id = await seedLinked(store, "local", "x-apple-reminder://r1");
  await store.update(id, { completed: true }); // pending (e.g. a delete/complete in flight)
  const { todos, changed } = await store.reconcile([]);
  expect(changed).toBe(false);
  expect(todos.find((t) => t.id === id)).toBeDefined();
});

test("reconcile() leaves a not-yet-linked local item untouched", async () => {
  const store = new TodoStore(dir);
  const { item } = await store.add("still syncing"); // no reminderId
  const { todos, changed } = await store.reconcile([]);
  expect(changed).toBe(false);
  expect(todos.find((t) => t.id === item.id)).toBeDefined();
});

test("reconcile() reports no change when local already matches Reminders", async () => {
  const store = new TodoStore(dir);
  await seedLinked(store, "same", "x-apple-reminder://r1");
  const { changed } = await store.reconcile([
    { id: "x-apple-reminder://r1", title: "same", completed: false },
  ]);
  expect(changed).toBe(false);
});
