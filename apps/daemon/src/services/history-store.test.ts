import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { frecency, HISTORY_MAX_ENTRIES, HISTORY_VISITS_KEPT } from "@shared";
import { HistoryStore } from "./history-store";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-history-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("read() is empty when no file exists", async () => {
  expect(await new HistoryStore(dir).read()).toEqual([]);
});

test("record() creates an entry and persists it next to config", async () => {
  const store = new HistoryStore(dir);
  await store.record("search", "cats", 1000);
  const reread = await new HistoryStore(dir).read();
  expect(reread).toEqual([{ kind: "search", value: "cats", visits: [1000], count: 1 }]);
  expect((await readFile(join(dir, "history.json"), "utf8")).endsWith("\n")).toBe(true);
});

test("record() updates the same (kind, value) and keeps kinds apart", async () => {
  const store = new HistoryStore(dir);
  await store.record("search", "x", 1);
  await store.record("search", "x", 2);
  await store.record("url", "x", 3);
  const entries = await store.read();
  expect(entries).toHaveLength(2);
  expect(entries.find((e) => e.kind === "search")).toEqual({
    kind: "search",
    value: "x",
    visits: [1, 2],
    count: 2,
  });
});

test("record() keeps only the newest visits but counts every use", async () => {
  const store = new HistoryStore(dir);
  const total = HISTORY_VISITS_KEPT + 5;
  for (let i = 1; i <= total; i++) await store.record("search", "q", i);
  const [entry] = await store.read();
  expect(entry?.count).toBe(total);
  expect(entry?.visits).toHaveLength(HISTORY_VISITS_KEPT);
  expect(entry?.visits[0]).toBe(total - HISTORY_VISITS_KEPT + 1);
  expect(entry?.visits.at(-1)).toBe(total);
});

test("record() evicts the lowest-frecency entries above the max", async () => {
  const now = 10_000_000_000;
  const entries = Array.from({ length: HISTORY_MAX_ENTRIES }, (_, i) => ({
    kind: "search",
    value: `old-${i}`,
    visits: [now - 1000 - i],
    count: 1,
  }));
  // The weakest entry: one very old visit.
  entries[7] = { kind: "search", value: "weakest", visits: [1], count: 1 };
  await writeFile(join(dir, "history.json"), JSON.stringify({ entries }));
  const store = new HistoryStore(dir);
  await store.record("search", "fresh", now);
  const after = await store.read();
  expect(after).toHaveLength(HISTORY_MAX_ENTRIES);
  expect(after.some((e) => e.value === "weakest")).toBe(false);
  expect(after.some((e) => e.value === "fresh")).toBe(true);
  const min = Math.min(...after.map((e) => frecency(e, now)));
  expect(min).toBeGreaterThan(frecency({ kind: "search", value: "w", visits: [1], count: 1 }, now));
});

test("a corrupt file is renamed, not deleted, and the history starts empty", async () => {
  await writeFile(join(dir, "history.json"), "{not json");
  const store = new HistoryStore(dir);
  expect(await store.read()).toEqual([]);
  const files = await readdir(dir);
  const moved = files.find((f) => f.startsWith("history.json.corrupt-"));
  expect(moved).toBeDefined();
  expect(files).not.toContain("history.json");
  expect(await readFile(join(dir, moved as string), "utf8")).toBe("{not json");
});

test("a wrong-shape file is treated as corrupt", async () => {
  await writeFile(join(dir, "history.json"), JSON.stringify([1, 2]));
  expect(await new HistoryStore(dir).read()).toEqual([]);
  expect((await readdir(dir)).some((f) => f.startsWith("history.json.corrupt-"))).toBe(true);
});

test("clear() empties the history on disk", async () => {
  const store = new HistoryStore(dir);
  await store.record("search", "a", 1);
  await store.clear();
  expect(await new HistoryStore(dir).read()).toEqual([]);
});

test("a javascript: url row on disk is dropped on load", async () => {
  const good = { kind: "url", value: "https://example.com", visits: [1], count: 1 };
  const bad = { kind: "url", value: "javascript:alert(1)", visits: [1], count: 1 };
  await writeFile(join(dir, "history.json"), JSON.stringify({ entries: [bad, good] }));
  expect(await new HistoryStore(dir).read()).toEqual([good] as never);
});

test("dropping an invalid entry on load keeps a copy of the original file", async () => {
  const good = { kind: "search", value: "ok", visits: [1], count: 1 };
  const original = JSON.stringify({ entries: [good, { kind: "nope" }] });
  await writeFile(join(dir, "history.json"), original);
  const store = new HistoryStore(dir);
  expect(await store.read()).toEqual([good] as never);
  const moved = (await readdir(dir)).find((f) => f.startsWith("history.json.corrupt-"));
  expect(moved).toBeDefined();
  expect(await readFile(join(dir, moved as string), "utf8")).toBe(original);
});

test("a cold read racing a record does not lose the record", async () => {
  const seed = { kind: "search", value: "old", visits: [1], count: 1 };
  await writeFile(join(dir, "history.json"), JSON.stringify({ entries: [seed] }));
  const store = new HistoryStore(dir);
  const [, , entries] = await Promise.all([
    store.read(),
    store.record("search", "new", 2),
    store.read(),
  ]);
  expect(entries).toBeDefined();
  const final = await new HistoryStore(dir).read();
  expect(final.map((e) => e.value).sort()).toEqual(["new", "old"]);
  expect((await store.read()).map((e) => e.value).sort()).toEqual(["new", "old"]);
});

test("concurrent cold reads share one load", async () => {
  const seed = { kind: "search", value: "old", visits: [1], count: 1 };
  await writeFile(join(dir, "history.json"), JSON.stringify({ entries: [seed] }));
  const store = new HistoryStore(dir);
  const [a, b] = await Promise.all([store.read(), store.read()]);
  expect(a).toBe(b);
});

test("clear() deletes history.json and is idempotent", async () => {
  const store = new HistoryStore(dir);
  await store.record("search", "a", 1);
  await store.clear();
  expect((await readdir(dir)).includes("history.json")).toBe(false);
  await store.clear();
  expect(await store.read()).toEqual([]);
});
