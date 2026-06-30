import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigStore, EventBus, WallpaperStore } from "@daemon/services";
import type { DaemonEvent, HealthResponse, PortyxConfig, WallpaperListResponse } from "@shared";
import { app, createApp } from "./app";

const DEV_ORIGIN = "http://localhost:37293";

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

test("CORS is allowed for the dev origin and absent for others", async () => {
  const allowed = await testApp.request("/api/health", {
    headers: { Origin: DEV_ORIGIN },
  });
  expect(allowed.headers.get("access-control-allow-origin")).toBe(DEV_ORIGIN);

  const denied = await testApp.request("/api/health", {
    headers: { Origin: "http://evil.example" },
  });
  expect(denied.headers.get("access-control-allow-origin")).toBeNull();
});

test("GET /api/wallpapers lists available wallpapers from the injected store", async () => {
  const wpDir = await mkdtemp(join(tmpdir(), "portyx-wp-"));
  try {
    await writeFile(join(wpDir, "a.jpg"), "x");
    await writeFile(join(wpDir, "b.png"), "x");
    const wpApp = createApp(new ConfigStore(dir), new EventBus(), {
      wallpapers: new WallpaperStore(wpDir, join(wpDir, ".cache")),
    });

    const res = await wpApp.request("/api/wallpapers");
    expect(res.status).toBe(200);
    const body = (await res.json()) as WallpaperListResponse;
    expect(body.wallpapers).toEqual(["a.jpg", "b.png"]);
  } finally {
    await rm(wpDir, { recursive: true, force: true });
  }
});

test("GET /api/wallpapers/:name 404s for an unknown or unsafe name", async () => {
  const wpApp = createApp(new ConfigStore(dir), new EventBus(), {
    wallpapers: new WallpaperStore(dir, join(dir, ".cache")),
  });
  expect((await wpApp.request("/api/wallpapers/missing.jpg")).status).toBe(404);
  expect((await wpApp.request("/api/wallpapers/..%2Fsecret.jpg")).status).toBe(404);
});

test("with webDist set, the daemon serves the SPA and falls back to index.html", async () => {
  const dist = await mkdtemp(join(tmpdir(), "portyx-dist-"));
  try {
    await writeFile(join(dist, "index.html"), '<div id="root"></div>', "utf8");
    await writeFile(join(dist, "app.js"), "console.log(1)", "utf8");
    const prodApp = createApp(new ConfigStore(dir), new EventBus(), { webDist: dist });

    // Root and real assets are served from disk.
    expect((await prodApp.request("/")).status).toBe(200);
    expect((await prodApp.request("/app.js")).status).toBe(200);

    // Unknown client routes fall back to the SPA shell (200 + index.html).
    const fallback = await prodApp.request("/some/client/route");
    expect(fallback.status).toBe(200);
    expect(await fallback.text()).toContain('id="root"');

    // Unknown API paths are still a real 404, not the SPA.
    expect((await prodApp.request("/api/nope")).status).toBe(404);
    // The API keeps working alongside static serving.
    expect((await prodApp.request("/api/health")).status).toBe(200);
  } finally {
    await rm(dist, { recursive: true, force: true });
  }
});
