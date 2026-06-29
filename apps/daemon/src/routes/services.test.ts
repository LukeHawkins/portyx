import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import type { ListeningPort, ServiceProbes } from "@daemon/services";
import { ConfigStore, EventBus, ServiceMonitor } from "@daemon/services";
import type { PortyxConfig, ServicesResponse } from "@shared";
import type { Hono } from "hono";

let dir: string;
let store: ConfigStore;
let app: Hono;

/** A monitor over fake probes: 3000 is a live `node`, nothing else listens. */
function buildApp(): Hono {
  const probes: ServiceProbes = {
    discover: async (): Promise<ListeningPort[]> => [{ port: 3000, command: "node" }],
    probe: async (port) => port === 3000,
    meta: async () => ({ title: "Vite App" }),
  };
  const monitor = new ServiceMonitor(store, new EventBus(), { probes });
  return createApp(store, new EventBus(), { monitor });
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-svc-route-"));
  store = new ConfigStore(dir);
  app = buildApp();
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function snapshot(res: Response): Promise<ServicesResponse["services"]> {
  return ((await res.json()) as ServicesResponse).services;
}

test("GET /api/services returns the snapshot", async () => {
  // Prime the monitor with one scan via a pin (the POST refreshes it).
  const res = await app.request("/api/services");
  expect(res.status).toBe(200);
  expect(Array.isArray(await snapshot(res))).toBe(true);
});

test("POST /api/services pins a service (201) and persists it", async () => {
  const res = await app.request("/api/services", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ port: 3000, name: "My Dev" }),
  });
  expect(res.status).toBe(201);

  const pinned = (await snapshot(res)).find((s) => s.port === 3000);
  expect(pinned).toMatchObject({ pinned: true, online: true, name: "My Dev" });

  // Persisted to the store.
  const config = (await (await app.request("/api/config")).json()) as PortyxConfig;
  expect(config.services).toHaveLength(1);
  expect(config.services[0]).toMatchObject({ port: 3000, name: "My Dev", autoDiscovered: false });
});

test("POST /api/services rejects an invalid body with the standard error shape", async () => {
  const res = await app.request("/api/services", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ port: 70000 }),
  });
  expect(res.status).toBe(400);
  const body = (await res.json()) as { code: string };
  expect(body.code).toBe("validation_failed");
});

test("POST /api/services rejects a non-JSON body as bad_request", async () => {
  const res = await app.request("/api/services", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{ not json",
  });
  expect(res.status).toBe(400);
  expect(((await res.json()) as { code: string }).code).toBe("bad_request");
});

test("PATCH /api/services/:port renames a pinned service", async () => {
  await app.request("/api/services", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ port: 3000 }),
  });

  const res = await app.request("/api/services/3000", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Renamed" }),
  });
  expect(res.status).toBe(200);
  expect((await snapshot(res)).find((s) => s.port === 3000)?.name).toBe("Renamed");
});

test("PATCH /api/services/:port 404s when no pin exists for the port", async () => {
  const res = await app.request("/api/services/4321", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "x" }),
  });
  expect(res.status).toBe(404);
  expect(((await res.json()) as { code: string }).code).toBe("not_found");
});

test("PATCH /api/services/:port 400s on an invalid port param", async () => {
  const res = await app.request("/api/services/0", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "x" }),
  });
  expect(res.status).toBe(400);
});

test("DELETE /api/services/:port unpins but keeps a still-listening service visible", async () => {
  await app.request("/api/services", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ port: 3000, name: "My Dev" }),
  });

  const res = await app.request("/api/services/3000", { method: "DELETE" });
  expect(res.status).toBe(200);

  // 3000 still listens, so it stays in the snapshot — just no longer pinned.
  const entry = (await snapshot(res)).find((s) => s.port === 3000);
  expect(entry).toMatchObject({ pinned: false, online: true });

  const config = (await (await app.request("/api/config")).json()) as PortyxConfig;
  expect(config.services).toHaveLength(0);
});
