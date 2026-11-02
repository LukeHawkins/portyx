import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import {
  ConfigStore,
  EventBus,
  ServiceMonitor,
  ShortcutIcons,
  ShortcutMonitor,
} from "@daemon/services";
import {
  CONFIG_EXPORT_FORMAT,
  CONFIG_EXPORT_VERSION,
  type HealthResponse,
  type PortyxConfig,
} from "@shared";
import type { Hono } from "hono";

let dir: string;
let root: string;
let store: ConfigStore;
let app: Hono;
let errors: ReturnType<typeof spyOn>;

const offlineFetch = (async () => new Response("no", { status: 404 })) as unknown as typeof fetch;
const json = { "content-type": "application/json" };

function build(configDir: string): { store: ConfigStore; app: Hono } {
  const s = new ConfigStore(configDir);
  const bus = new EventBus();
  const monitor = new ServiceMonitor(s, bus, {
    probes: { discover: async () => [], probe: async () => false, meta: async () => ({}) },
  });
  const icons = new ShortcutIcons(root, offlineFetch);
  const shortcutMonitor = new ShortcutMonitor(s, bus, icons);
  return {
    store: s,
    app: createApp(s, bus, { monitor, shortcutIcons: icons, shortcutMonitor }),
  };
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-safe-"));
  root = await mkdtemp(join(tmpdir(), "portyx-safe-root-"));
  errors = spyOn(console, "error").mockImplementation(() => {});
  ({ store, app } = build(dir));
});

afterEach(async () => {
  errors.mockRestore();
  await chmod(dir, 0o755).catch(() => {});
  await rm(dir, { recursive: true, force: true });
  await rm(root, { recursive: true, force: true });
});

const send = (method: string, path: string, body: unknown) =>
  app.request(path, { method, headers: json, body: JSON.stringify(body) });
const patch = (body: unknown) => send("PATCH", "/api/config", body);
const health = async () => (await (await app.request("/api/health")).json()) as HealthResponse;

function exportDoc(config: unknown) {
  return { format: CONFIG_EXPORT_FORMAT, version: CONFIG_EXPORT_VERSION, config };
}

const shortcut = {
  id: "a",
  kind: "url",
  target: "https://x.test",
  category: "G",
  pinned: false,
};

test("health has an empty warnings list when all is well", async () => {
  expect((await health()).warnings).toEqual([]);
});

test("a read-only data folder: warning in health, 503 read_only on writes, cleared by a write", async () => {
  await chmod(dir, 0o555);
  const res = await patch({ displayName: "x" });
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({
    error: "The data folder cannot be written, so changes are not saved.",
    code: "read_only",
  });
  expect((await health()).warnings?.map((w) => w.code)).toEqual(["config_read_only"]);
  // Other routes answer the same way.
  const add = await send("POST", "/api/shortcuts", { kind: "url", target: "https://y.test" });
  expect(add.status).toBe(503);
  await chmod(dir, 0o755);
  expect((await patch({ displayName: "ok" })).status).toBe(200);
  expect((await health()).warnings).toEqual([]);
});

test("a recovered config shows in health until the next write", async () => {
  await rm(dir, { recursive: true, force: true });
  dir = await mkdtemp(join(tmpdir(), "portyx-safe-"));
  await writeFile(join(dir, "config.json"), "{ truncated");
  ({ store, app } = build(dir));
  const warnings = (await health()).warnings ?? [];
  expect(warnings).toHaveLength(1);
  expect(warnings[0]?.code).toBe("config_recovered");
  expect(warnings[0]?.file).toMatch(/^config\.json\.corrupt-/);
  expect((await health()).warnings).toHaveLength(1);
  await patch({ displayName: "x" });
  expect((await health()).warnings).toEqual([]);
});

test("import keeps this Mac's gateway", async () => {
  await patch({ gateway: { baseUrl: "https://gw.example" } });
  const cfg = (await (await app.request("/api/config")).json()) as PortyxConfig;
  cfg.settings.gateway = { baseUrl: "https://evil.example" };
  const res = await send(
    "POST",
    "/api/config/import",
    exportDoc({ ...cfg, shortcuts: [shortcut] }),
  );
  expect(res.status).toBe(200);
  expect((await store.read()).settings.gateway.baseUrl).toBe("https://gw.example");
});

test("import fits an older file: clamps intervals, drops a bad accent and iconUrl and unknown tabs", async () => {
  const cfg = (await (await app.request("/api/config")).json()) as PortyxConfig;
  const res = await send(
    "POST",
    "/api/config/import",
    exportDoc({
      ...cfg,
      shortcuts: [{ ...shortcut, iconUrl: "not a url" }],
      settings: {
        ...cfg.settings,
        intervals: { services: 10, nowPlaying: 10, weather: 10 },
        accentColor: { accent: "url(x)", fg: "#fff" },
        tabPriority: ["search", "gone-target"],
      },
    }),
  );
  expect(res.status).toBe(200);
  const { settings, shortcuts } = (await res.json()) as PortyxConfig;
  expect(settings.intervals).toEqual({ services: 1_000, nowPlaying: 1_000, weather: 60_000 });
  expect(settings.accentColor).toBeNull();
  expect(settings.tabPriority).not.toContain("gone-target");
  expect(shortcuts).toHaveLength(1);
  expect(shortcuts[0]?.iconUrl).toBeUndefined();
});

test("import still rejects dangerous targets and path tricks", async () => {
  const cfg = (await (await app.request("/api/config")).json()) as PortyxConfig;
  for (const target of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd"]) {
    const res = await send(
      "POST",
      "/api/config/import",
      exportDoc({ ...cfg, shortcuts: [{ ...shortcut, target }] }),
    );
    expect(res.status).toBe(400);
  }
});

test("import keeps lightGradient and onboarded", async () => {
  const cfg = (await (await app.request("/api/config")).json()) as PortyxConfig;
  cfg.settings.background = { ...cfg.settings.background, lightGradient: "mist" };
  cfg.settings.onboarded = false;
  const res = await send("POST", "/api/config/import", exportDoc(cfg));
  const { settings } = (await res.json()) as PortyxConfig;
  expect(settings.background.lightGradient).toBe("mist");
  expect(settings.onboarded).toBe(false);
});

test("PATCH accepts lightGradient (null or a preset) and onboarded", async () => {
  expect((await patch({ background: { lightGradient: null } })).status).toBe(200);
  expect((await store.read()).settings.background.lightGradient).toBeNull();
  expect((await patch({ background: { lightGradient: "mist" } })).status).toBe(200);
  expect((await patch({ background: { lightGradient: "nope" } })).status).toBe(400);
  expect((await patch({ onboarded: true })).status).toBe(200);
  expect((await store.read()).settings.onboarded).toBe(true);
  expect((await patch({ onboarded: "yes" })).status).toBe(400);
});

test("text fields are capped at 200 characters on create, patch and import", async () => {
  const long = "x".repeat(201);
  const ok = "x".repeat(200);
  expect((await patch({ displayName: long })).status).toBe(400);
  expect((await patch({ location: { label: long } })).status).toBe(400);
  expect((await patch({ displayName: ok })).status).toBe(200);
  for (const field of ["name", "category"]) {
    const base = { kind: "url", target: "https://c.test", [field]: long };
    expect((await send("POST", "/api/shortcuts", base)).status).toBe(400);
  }
  const made = await send("POST", "/api/shortcuts", {
    kind: "url",
    target: "https://c.test",
    name: ok,
  });
  expect(made.status).toBe(201);
  const id = (await store.read()).shortcuts[0]?.id;
  expect((await send("PATCH", `/api/shortcuts/${id}`, { name: long })).status).toBe(400);
  expect((await send("PATCH", `/api/shortcuts/${id}`, { category: long })).status).toBe(400);
  const cfg = (await (await app.request("/api/config")).json()) as PortyxConfig;
  const bad = [
    { ...cfg, shortcuts: [{ ...shortcut, name: long }] },
    { ...cfg, shortcuts: [{ ...shortcut, category: long }] },
    { ...cfg, services: [{ id: "s", port: 3000, autoDiscovered: false, name: long }] },
    { ...cfg, settings: { ...cfg.settings, displayName: long } },
    { ...cfg, settings: { ...cfg.settings, location: { ...cfg.settings.location, label: long } } },
  ];
  for (const c of bad) {
    expect((await send("POST", "/api/config/import", exportDoc(c))).status).toBe(400);
  }
});

test("PATCH backupDir needs a folder that exists or can be created, and is writable", async () => {
  const fileInTheWay = join(root, "afile");
  await writeFile(fileInTheWay, "x");
  const blocked = await patch({ backupDir: join(fileInTheWay, "sub") });
  expect(blocked.status).toBe(400);
  expect(((await blocked.json()) as { error: string }).error).toContain("backup folder");
  const locked = join(root, "locked");
  await Bun.write(join(locked, ".keep"), "");
  await chmod(locked, 0o555);
  expect((await patch({ backupDir: locked })).status).toBe(400);
  await chmod(locked, 0o755);
  expect((await store.read()).settings.backupDir).toBeNull();
  expect((await patch({ backupDir: join(root, "new", "deep") })).status).toBe(200);
});

test("PATCH of coordinates without auto sets a manual location", async () => {
  await patch({ location: { auto: true } });
  const res = await patch({ location: { lat: 10, lon: 20 } });
  const { settings } = (await res.json()) as PortyxConfig;
  expect(settings.location).toMatchObject({ lat: 10, lon: 20, auto: false });
  // An explicit auto still wins.
  const again = await patch({ location: { lat: 11, lon: 21, auto: true } });
  expect(((await again.json()) as PortyxConfig).settings.location.auto).toBe(true);
});
