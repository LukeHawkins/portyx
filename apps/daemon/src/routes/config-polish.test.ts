import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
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
import { AiTokenStore } from "@daemon/services/ai-token-store";
import {
  CONFIG_EXPORT_FORMAT,
  CONFIG_EXPORT_VERSION,
  type HealthResponse,
  type PortyxConfig,
} from "@shared";
import type { Hono } from "hono";

let root: string;
let dirs: string[];
let errors: ReturnType<typeof spyOn>;
let savedToken: string | undefined;

const offlineFetch = (async () => new Response("no", { status: 404 })) as unknown as typeof fetch;
const json = { "content-type": "application/json" };

async function freshDir(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), "portyx-cpolish-"));
  dirs.push(d);
  return d;
}

function build(
  configDir: string,
  aiTokens: AiTokenStore = new AiTokenStore(configDir),
): { store: ConfigStore; app: Hono } {
  const store = new ConfigStore(configDir);
  const bus = new EventBus();
  const monitor = new ServiceMonitor(store, bus, {
    probes: { discover: async () => [], probe: async () => false, meta: async () => ({}) },
  });
  const icons = new ShortcutIcons(root, offlineFetch);
  const shortcutMonitor = new ShortcutMonitor(store, bus, icons);
  return {
    store,
    app: createApp(store, bus, { monitor, shortcutIcons: icons, shortcutMonitor, aiTokens }),
  };
}

beforeEach(async () => {
  dirs = [];
  root = await mkdtemp(join(tmpdir(), "portyx-cpolish-root-"));
  errors = spyOn(console, "error").mockImplementation(() => {});
  savedToken = process.env.PORTYX_AI_TOKEN;
  delete process.env.PORTYX_AI_TOKEN;
});

afterEach(async () => {
  errors.mockRestore();
  if (savedToken !== undefined) process.env.PORTYX_AI_TOKEN = savedToken;
  for (const d of [...dirs, root]) await rm(d, { recursive: true, force: true });
});

const send = (app: Hono, method: string, path: string, body: unknown) =>
  app.request(path, { method, headers: json, body: JSON.stringify(body) });
const exportDoc = (config: unknown) => ({
  format: CONFIG_EXPORT_FORMAT,
  version: CONFIG_EXPORT_VERSION,
  config,
});
const entry = { id: "a", kind: "url", target: "https://x.test", category: "G", pinned: false };

test("two apps never share health warnings", async () => {
  const a = await freshDir();
  await writeFile(join(a, "config.json"), "{ truncated");
  const first = build(a);
  const second = build(await freshDir());
  const warn = async (app: Hono) =>
    ((await (await app.request("/api/health")).json()) as HealthResponse).warnings;
  expect((await warn(first.app))?.map((w) => w.code)).toEqual(["config_recovered"]);
  expect(await warn(second.app)).toEqual([]);
});

/** Back up a config with this gateway into a fresh folder; return the folder and file. */
async function backupWith(baseUrl: string): Promise<{ bk: string; file: string }> {
  const bk = await freshDir();
  const src = build(await freshDir());
  await src.store.addShortcut({
    kind: "url",
    target: "https://e.com",
    category: "G",
    pinned: false,
  });
  await src.store.patchSettings({ backupDir: bk, gateway: { baseUrl } });
  const { createBackupService } = await import("@daemon/app");
  await createBackupService(src.store).run();
  const file = (await readdir(bk)).find((n) => n.startsWith("config-"));
  expect(file).toBeDefined();
  return { bk, file: file as string };
}

type Restored = PortyxConfig & { restoreNotes?: string[] };

test("restore refuses a non-loopback gateway, keeps this Mac's and adds a note", async () => {
  const { bk, file } = await backupWith("https://attacker.example");
  const dst = build(await freshDir());
  await dst.store.patchSettings({ backupDir: bk });
  const res = await send(dst.app, "POST", "/api/config/restore", { file });
  expect(res.status).toBe(200);
  const body = (await res.json()) as Restored;
  expect(body.settings.gateway.baseUrl).toBe("");
  expect(body.restoreNotes).toEqual(["gateway_not_restored"]);
  expect((await dst.store.read()).settings.gateway.baseUrl).toBe("");
});

test("restore refusing a gateway keeps the current non-default one", async () => {
  const { bk, file } = await backupWith("https://attacker.example");
  const dst = build(await freshDir());
  await dst.store.patchSettings({ backupDir: bk, gateway: { baseUrl: "http://localhost:9000" } });
  const body = (await (
    await send(dst.app, "POST", "/api/config/restore", { file })
  ).json()) as Restored;
  expect(body.settings.gateway.baseUrl).toBe("http://localhost:9000");
  expect(body.restoreNotes).toEqual(["gateway_not_restored", "ai_token_not_restored"]);
});

for (const url of ["http://127.0.0.1:8787", "http://localhost:3000", "http://[::1]:8787"]) {
  test(`restore takes the loopback gateway ${url} and says the token is missing`, async () => {
    const { bk, file } = await backupWith(url);
    const dst = build(await freshDir());
    await dst.store.patchSettings({ backupDir: bk });
    const res = await send(dst.app, "POST", "/api/config/restore", { file });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Restored;
    expect(body.settings.gateway.baseUrl).toBe(url);
    expect(body.restoreNotes).toEqual(["ai_token_not_restored"]);
    expect((await dst.store.read()).settings.gateway.baseUrl).toBe(url);
  });
}

test("restore refuses 127.5.6.7: the AI proxy refuses it too", async () => {
  const { bk, file } = await backupWith("http://127.5.6.7:8787");
  const dst = build(await freshDir());
  await dst.store.patchSettings({ backupDir: bk });
  const body = (await (
    await send(dst.app, "POST", "/api/config/restore", { file })
  ).json()) as Restored;
  expect(body.settings.gateway.baseUrl).toBe("");
  expect(body.restoreNotes).toEqual(["gateway_not_restored"]);
});

test("restore adds no gateway note when the refused gateway equals this Mac's", async () => {
  const { bk, file } = await backupWith("https://attacker.example");
  const dst = build(await freshDir());
  await dst.store.patchSettings({
    backupDir: bk,
    gateway: { baseUrl: "https://attacker.example" },
  });
  const body = (await (
    await send(dst.app, "POST", "/api/config/restore", { file })
  ).json()) as Restored;
  expect(body.settings.gateway.baseUrl).toBe("https://attacker.example");
  expect(body.restoreNotes).toEqual(["ai_token_not_restored"]);
});

test("restore of an empty gateway adds no notes", async () => {
  const { bk, file } = await backupWith("");
  const dst = build(await freshDir());
  await dst.store.patchSettings({ backupDir: bk });
  const body = (await (
    await send(dst.app, "POST", "/api/config/restore", { file })
  ).json()) as Restored;
  expect(body.settings.gateway.baseUrl).toBe("");
  expect(body.restoreNotes).toBeUndefined();
});

test("restore reads the injected token store for the token note", async () => {
  const { bk, file } = await backupWith("http://127.0.0.1:8787");
  const tokens = new AiTokenStore(await freshDir());
  await tokens.set("injected-token-1234567890");
  // The config dir holds no ai-token file: only the injected store has a token.
  const dst = build(await freshDir(), tokens);
  await dst.store.patchSettings({ backupDir: bk });
  const body = (await (
    await send(dst.app, "POST", "/api/config/restore", { file })
  ).json()) as Restored;
  expect(body.settings.gateway.baseUrl).toBe("http://127.0.0.1:8787");
  expect(body.restoreNotes).toBeUndefined();
});

test("import of an outside file keeps the current gateway", async () => {
  const { store, app } = build(await freshDir());
  await store.patchSettings({ gateway: { baseUrl: "https://mine.example" } });
  const cfg = (await (await app.request("/api/config")).json()) as PortyxConfig;
  cfg.settings.gateway = { baseUrl: "https://theirs.example" };
  const res = await send(app, "POST", "/api/config/import", exportDoc(cfg));
  expect(res.status).toBe(200);
  const body = (await res.json()) as PortyxConfig & { restoreNotes?: string[] };
  expect(body.settings.gateway.baseUrl).toBe("https://mine.example");
  expect(body.restoreNotes).toBeUndefined();
});

test("import: a tabPriority of only unknown targets falls back to the default, not []", async () => {
  const { app } = build(await freshDir());
  const cfg = (await (await app.request("/api/config")).json()) as PortyxConfig;
  cfg.settings.tabPriority = ["gone", "also-gone"] as never;
  const res = await send(app, "POST", "/api/config/import", exportDoc(cfg));
  expect(res.status).toBe(200);
  const body = (await res.json()) as PortyxConfig;
  expect(body.settings.tabPriority.length).toBeGreaterThan(0);
});

test("an empty tabPriority list is still kept", async () => {
  const { app } = build(await freshDir());
  const cfg = (await (await app.request("/api/config")).json()) as PortyxConfig;
  cfg.settings.tabPriority = [];
  const res = await send(app, "POST", "/api/config/import", exportDoc(cfg));
  expect(((await res.json()) as PortyxConfig).settings.tabPriority).toEqual([]);
});

test("target and iconUrl are capped at 2048 characters on create, patch and import", async () => {
  const { store, app } = build(await freshDir());
  const longUrl = `https://x.test/${"a".repeat(2040)}`;
  const okUrl = `https://x.test/${"a".repeat(2000)}`;
  expect((await send(app, "POST", "/api/shortcuts", { kind: "url", target: longUrl })).status).toBe(
    400,
  );
  expect(
    (
      await send(app, "POST", "/api/shortcuts", {
        kind: "url",
        target: "https://x.test",
        iconUrl: longUrl,
      })
    ).status,
  ).toBe(400);
  const created = await send(app, "POST", "/api/shortcuts", { kind: "url", target: okUrl });
  expect(created.status).toBe(201);
  const id = (await store.read()).shortcuts[0]?.id;
  expect((await send(app, "PATCH", `/api/shortcuts/${id}`, { target: longUrl })).status).toBe(400);
  expect((await send(app, "PATCH", `/api/shortcuts/${id}`, { iconUrl: longUrl })).status).toBe(400);
  const cfg = (await (await app.request("/api/config")).json()) as PortyxConfig;
  const bad = await send(
    app,
    "POST",
    "/api/config/import",
    exportDoc({ ...cfg, shortcuts: [{ ...entry, target: longUrl }] }),
  );
  expect(bad.status).toBe(400);
});

test("PATCH with the daemon's own icon path drops it and still saves the other fields", async () => {
  const { store, app } = build(await freshDir());
  await send(app, "POST", "/api/shortcuts", {
    kind: "url",
    target: "https://x.test",
  });
  const id = (await store.read()).shortcuts[0]?.id;
  const res = await send(app, "PATCH", `/api/shortcuts/${id}`, {
    name: "Renamed",
    iconUrl: "/api/shortcuts/icons/abc123",
  });
  expect(res.status).toBe(200);
  const config = (await (await app.request("/api/config")).json()) as PortyxConfig;
  expect(config.shortcuts[0]?.name).toBe("Renamed");
  expect(config.shortcuts[0]?.iconUrl).toBeUndefined();
});

test("import drops the daemon's own icon path and keeps the shortcut", async () => {
  const { app } = build(await freshDir());
  const cfg = (await (await app.request("/api/config")).json()) as PortyxConfig;
  const res = await send(
    app,
    "POST",
    "/api/config/import",
    exportDoc({ ...cfg, shortcuts: [{ ...entry, iconUrl: "/api/shortcuts/icons/abc123" }] }),
  );
  expect(res.status).toBe(200);
  expect(((await res.json()) as PortyxConfig).shortcuts[0]?.iconUrl).toBeUndefined();
});

test("a write that makes the config larger than 1 MiB returns 413 config_too_large", async () => {
  const { store, app } = build(await freshDir());
  const config = await store.read();
  config.shortcuts = Array.from({ length: 330 }, (_, i) => ({
    ...entry,
    id: `s${i}`,
    kind: "url" as const,
    target: `https://x.test/${"a".repeat(3000)}`,
  }));
  await store.write(config);
  // Fill the last bytes under the limit, so one more setting tips it over.
  const size = JSON.stringify(config, null, 2).length;
  config.shortcuts[0] = {
    ...(config.shortcuts[0] as (typeof config.shortcuts)[number]),
    target: `https://x.test/${"a".repeat(3000 + 1024 * 1024 - size - 60)}`,
  };
  await store.write(config);
  const res = await send(app, "PATCH", "/api/config", { displayName: "x".repeat(150) });
  expect(res.status).toBe(413);
  expect(((await res.json()) as { code: string }).code).toBe("config_too_large");
  expect((await store.read()).settings.displayName).not.toBe("x".repeat(150));
});

test("Detect my location runs one IP lookup and leaves auto-detect off", async () => {
  const { app } = build(await freshDir());
  const realFetch = globalThis.fetch;
  let lookups = 0;
  globalThis.fetch = (async () => {
    lookups++;
    return Response.json({ success: true, city: "Lisbon", latitude: 38.7223, longitude: -9.1393 });
  }) as unknown as typeof fetch;
  try {
    const res = await send(app, "POST", "/api/config/detect-location", {});
    expect(res.status).toBe(200);
    const location = ((await res.json()) as PortyxConfig).settings.location;
    expect(location.label).toBe("Lisbon");
    expect(location.auto).toBe(false);
    expect(lookups).toBe(1);
  } finally {
    globalThis.fetch = realFetch;
  }
});
