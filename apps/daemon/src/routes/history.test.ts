import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import { ConfigStore, EventBus, HistoryStore } from "@daemon/services";
import { HISTORY_VALUE_MAX, type HistoryResponse } from "@shared";
import type { Hono } from "hono";

let dir: string;
let config: ConfigStore;
let app: Hono;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-history-route-"));
  config = new ConfigStore(dir);
  app = createApp(config, new EventBus(), { history: new HistoryStore(dir) });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function post(body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return Promise.resolve(
    app.request("/api/history", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

async function list(): Promise<HistoryResponse> {
  return (await (await app.request("/api/history")).json()) as HistoryResponse;
}

test("GET starts empty; POST records and returns 204", async () => {
  expect((await list()).entries).toEqual([]);
  expect((await post({ kind: "url", value: "https://example.com/a" })).status).toBe(204);
  const { entries } = await list();
  expect(entries).toHaveLength(1);
  expect(entries[0]?.count).toBe(1);
});

test("search values are trimmed and whitespace-collapsed", async () => {
  await post({ kind: "search", value: "  hello \n  world  " });
  expect((await list()).entries[0]?.value).toBe("hello world");
});

test("invalid records are rejected with 400", async () => {
  const bad: unknown[] = [
    { kind: "nope", value: "x" },
    { kind: "search", value: "a".repeat(HISTORY_VALUE_MAX + 1) },
    { kind: "search", value: "" },
    { kind: "search", value: "   " },
    { kind: "url", value: "javascript:alert(1)" },
    { kind: "url", value: "not a url" },
    { kind: "shortcut", value: "missing-id" },
    { kind: "search", value: "x", extra: 1 },
    "[]",
    "{bad json",
  ];
  for (const body of bad) expect((await post(body)).status).toBe(400);
  expect((await list()).entries).toEqual([]);
});

test("a body over 16 KB is rejected", async () => {
  // Valid JSON and a valid record: only the size makes it fail.
  const res = await post(`${JSON.stringify({ kind: "search", value: "x" })}${" ".repeat(20_000)}`);
  expect(res.status).toBe(400);
});

test("GET hides shortcut entries whose shortcut was deleted", async () => {
  const { shortcut } = await config.addShortcut({
    kind: "url",
    target: "https://example.com",
    category: "x",
    pinned: false,
  });
  expect((await post({ kind: "shortcut", value: shortcut.id })).status).toBe(204);
  expect((await list()).entries).toHaveLength(1);
  await config.removeShortcut(shortcut.id);
  expect((await list()).entries).toEqual([]);
});

test("DELETE clears the history", async () => {
  await post({ kind: "search", value: "a" });
  const res = await app.request("/api/history", { method: "DELETE" });
  expect(res.status).toBe(204);
  expect((await list()).entries).toEqual([]);
});

test("a history value is never logged", async () => {
  const spies = [spyOn(console, "log"), spyOn(console, "warn"), spyOn(console, "error")];
  await post({ kind: "search", value: "secret-query" });
  await post({ kind: "url", value: "javascript:secret-query" });
  const logged = spies.flatMap((s) => s.mock.calls.flat().map(String)).join(" ");
  for (const s of spies) s.mockRestore();
  expect(logged).not.toContain("secret-query");
});

async function setHistory(on: boolean): Promise<Response> {
  return app.request("/api/config", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ searchHistory: on }),
  });
}

test("when history is off: POST is 409 history_disabled, writes nothing, GET is empty", async () => {
  await setHistory(false);
  const res = await post({ kind: "search", value: "a" });
  expect(res.status).toBe(409);
  expect(((await res.json()) as { code: string }).code).toBe("history_disabled");
  expect((await list()).entries).toEqual([]);
  await setHistory(true);
  expect((await list()).entries).toEqual([]);
  expect(existsSync(join(dir, "history.json"))).toBe(false);
});

test("switching history off deletes history.json; switching on records again", async () => {
  await post({ kind: "search", value: "a" });
  expect(existsSync(join(dir, "history.json"))).toBe(true);
  expect((await setHistory(false)).status).toBe(200);
  expect(existsSync(join(dir, "history.json"))).toBe(false);
  // Off then off again is a no-op, not an error.
  expect((await setHistory(false)).status).toBe(200);
  await setHistory(true);
  expect((await list()).entries).toEqual([]);
  expect((await post({ kind: "search", value: "b" })).status).toBe(204);
  expect((await list()).entries.map((e) => e.value)).toEqual(["b"]);
});

test("GET is empty when history is off, even if entries are on disk", async () => {
  await post({ kind: "search", value: "a" });
  // Flip the flag without the settings hook, so the entry stays on disk.
  const current = await config.read();
  await config.write({ ...current, settings: { ...current.settings, searchHistory: false } });
  expect((await list()).entries).toEqual([]);
});

test("a failing history clear does not fail the settings PATCH or skip the config event", async () => {
  const events: string[] = [];
  const bus = new EventBus();
  bus.subscribe((e) => events.push(e.type));
  const failing = new HistoryStore(dir);
  failing.clear = async () => {
    throw new Error("disk full");
  };
  const local = createApp(config, bus, { history: failing });
  const errors = spyOn(console, "error").mockImplementation(() => {});
  try {
    const res = await local.request("/api/config", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ searchHistory: false }),
    });
    expect(res.status).toBe(200);
    expect(events).toContain("config");
  } finally {
    errors.mockRestore();
  }
});
