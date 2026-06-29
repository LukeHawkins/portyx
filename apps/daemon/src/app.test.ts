import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigStore, EventBus } from "@daemon/services";
import type { DaemonEvent, HealthResponse, PortyxConfig } from "@shared";
import { app, createApp } from "./app";

test("GET /api/health returns an ok health payload", async () => {
  const res = await app.request("/api/health");
  expect(res.status).toBe(200);

  const body = (await res.json()) as HealthResponse;
  expect(body.status).toBe("ok");
  expect(body.service).toBe("portyx-daemon");
  expect(typeof body.timestamp).toBe("string");
  expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
});

test("unknown routes 404", async () => {
  const res = await app.request("/nope");
  expect(res.status).toBe(404);
});

// Integration: the full edge → store → broadcast path on a throwaway store.
let dir: string;
let testApp: ReturnType<typeof createApp>;
let bus: EventBus;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-app-"));
  bus = new EventBus();
  testApp = createApp(new ConfigStore(dir), bus);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("GET /api/config returns the full config document", async () => {
  const res = await testApp.request("/api/config");
  expect(res.status).toBe(200);

  const config = (await res.json()) as PortyxConfig;
  expect(config.settings.theme).toBe("dark");
  expect(config.services).toEqual([]);
  expect(config.shortcuts).toEqual([]);
});

test("PATCH /api/config applies a valid patch and broadcasts the new config", async () => {
  const events: DaemonEvent[] = [];
  bus.subscribe((e) => events.push(e));

  const res = await testApp.request("/api/config", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ theme: "light", location: { label: "Berlin" } }),
  });
  expect(res.status).toBe(200);

  const config = (await res.json()) as PortyxConfig;
  expect(config.settings.theme).toBe("light");
  expect(config.settings.location.label).toBe("Berlin");

  // The change was broadcast so other tabs converge, and it persisted.
  expect(events).toHaveLength(1);
  expect(events[0]).toEqual({ type: "config", data: config });

  const reread = (await (await testApp.request("/api/config")).json()) as PortyxConfig;
  expect(reread.settings.theme).toBe("light");
});

test("PATCH /api/config rejects an invalid body with the standard error shape", async () => {
  const events: DaemonEvent[] = [];
  bus.subscribe((e) => events.push(e));

  const res = await testApp.request("/api/config", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ theme: "neon" }),
  });
  expect(res.status).toBe(400);

  const body = (await res.json()) as { error: string; code: string };
  expect(body.code).toBe("validation_failed");
  expect(typeof body.error).toBe("string");

  // A rejected patch neither broadcasts nor persists.
  expect(events).toHaveLength(0);
});

test("PATCH /api/config rejects a non-JSON body as bad_request", async () => {
  const res = await testApp.request("/api/config", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: "{ not json",
  });
  expect(res.status).toBe(400);

  const body = (await res.json()) as { code: string };
  expect(body.code).toBe("bad_request");
});
