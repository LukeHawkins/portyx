import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import type { RemindersProbes } from "@daemon/services";
import { ConfigStore, EventBus, TodoStore, TodoSync } from "@daemon/services";
import type { TodosResponse } from "@shared";
import type { Hono } from "hono";

/** A no-op Reminders surface: the route tests assert on the local snapshot, not sync. */
const fakeProbes: RemindersProbes = {
  list: async () => [],
  create: async () => "x-apple-reminder://fake",
  setCompleted: async () => {},
  setTitle: async () => {},
  remove: async () => {},
};

let dir: string;
let app: Hono;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-todos-route-"));
  const bus = new EventBus();
  // Never start() the engine, so no poll loop and no osascript.
  const todos = new TodoSync(new TodoStore(dir), bus, { probes: fakeProbes });
  app = createApp(new ConfigStore(dir), bus, { todos });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function post(body: unknown): Promise<Response> {
  return app.request("/api/todos", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("GET /api/todos returns an empty list initially", async () => {
  const res = await app.request("/api/todos");
  expect(res.status).toBe(200);
  expect(((await res.json()) as TodosResponse).todos).toEqual([]);
});

test("POST /api/todos adds a to-do and returns the optimistic snapshot", async () => {
  const res = await post({ title: "Buy milk" });
  expect(res.status).toBe(201);
  const { todos } = (await res.json()) as TodosResponse;
  expect(todos).toHaveLength(1);
  expect(todos[0]).toMatchObject({ title: "Buy milk", completed: false, pending: true });
});

test("POST /api/todos rejects a missing/blank title or unknown field with 400", async () => {
  expect((await post({})).status).toBe(400);
  expect((await post({ title: "   " })).status).toBe(400);
  expect((await post({ title: "x", foo: 1 })).status).toBe(400);
});

test("PATCH /api/todos/:id toggles completion", async () => {
  const id = ((await (await post({ title: "task" })).json()) as TodosResponse).todos[0]?.id;
  const res = await app.request(`/api/todos/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ completed: true }),
  });
  expect(res.status).toBe(200);
  const { todos } = (await res.json()) as TodosResponse;
  expect(todos.find((t) => t.id === id)?.completed).toBe(true);
});

test("PATCH /api/todos/:id 404s for an unknown id and 400s for a bad patch", async () => {
  const notFound = await app.request("/api/todos/nope", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ completed: true }),
  });
  expect(notFound.status).toBe(404);

  const id = ((await (await post({ title: "task" })).json()) as TodosResponse).todos[0]?.id;
  const empty = await app.request(`/api/todos/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  expect(empty.status).toBe(400);
});

test("DELETE /api/todos/:id removes the to-do, 404s for an unknown id", async () => {
  const id = ((await (await post({ title: "task" })).json()) as TodosResponse).todos[0]?.id;
  const ok = await app.request(`/api/todos/${id}`, { method: "DELETE" });
  expect(ok.status).toBe(200);
  expect(((await ok.json()) as TodosResponse).todos).toEqual([]);

  const gone = await app.request(`/api/todos/${id}`, { method: "DELETE" });
  expect(gone.status).toBe(404);
});

test("POST /api/todos/refresh returns a 200 snapshot", async () => {
  const res = await app.request("/api/todos/refresh", { method: "POST" });
  expect(res.status).toBe(200);
  expect((await res.json()) as TodosResponse).toHaveProperty("todos");
});
