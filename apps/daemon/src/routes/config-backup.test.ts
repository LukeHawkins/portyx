import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, createBackupService } from "@daemon/app";
import {
  BackupService,
  ConfigStore,
  EventBus,
  ServiceMonitor,
  ShortcutIcons,
  ShortcutMonitor,
} from "@daemon/services";
import type { BackupStatus, ConfigExport, ImportErrorResponse, PortyxConfig } from "@shared";
import type { Hono } from "hono";
import { validateConfigExport } from "./config-import-validation";

let dir: string;
let bkRoot: string;
let store: ConfigStore;
let bus: EventBus;
let backup: BackupService;
let app: Hono;
let events: string[];

const offlineFetch = (async () => new Response("no", { status: 404 })) as unknown as typeof fetch;

/** An app over fake probes and a no-network fetch: nothing here touches lsof or the web. */
function build(
  configDir: string,
  b?: BackupService,
): { store: ConfigStore; app: Hono; backup: BackupService } {
  const s = new ConfigStore(configDir);
  const backupSvc = b ?? createBackupService(s);
  const monitor = new ServiceMonitor(s, bus, {
    probes: { discover: async () => [], probe: async () => false, meta: async () => ({}) },
  });
  const icons = new ShortcutIcons(bkRoot, offlineFetch);
  const shortcutMonitor = new ShortcutMonitor(s, bus, icons);
  return {
    store: s,
    backup: backupSvc,
    app: createApp(s, bus, { backup: backupSvc, monitor, shortcutIcons: icons, shortcutMonitor }),
  };
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-imp-"));
  bkRoot = await mkdtemp(join(tmpdir(), "portyx-imp-bk-"));
  bus = new EventBus();
  events = [];
  bus.subscribe((e) => events.push(e.type));
  ({ store, app, backup } = build(dir));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
  await rm(bkRoot, { recursive: true, force: true });
});

const json = { "content-type": "application/json" };

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return app.request(path, {
    method: "POST",
    headers: { ...json, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function seed(): Promise<void> {
  await store.addShortcut({
    kind: "url",
    target: "https://example.com",
    name: "Ex",
    category: "Dev",
    pinned: true,
  });
  await store.addShortcut({ kind: "app", target: "Safari", category: "General", pinned: false });
  await store.upsertService({ port: 3000, name: "web", group: "dev" });
  await store.patchSettings({
    theme: "light",
    displayName: "Luke",
    showShortcutLabels: false,
    accentColor: { accent: "#f00", fg: "#fff" },
    backupDir: bkRoot,
    location: { lat: 1, lon: 2, label: "X" },
  });
}

async function exportDoc(): Promise<ConfigExport> {
  return (await (await app.request("/api/config/export")).json()) as ConfigExport;
}

test("GET /export returns the envelope with an attachment filename", async () => {
  await seed();
  const res = await app.request("/api/config/export");
  expect(res.status).toBe(200);
  expect(res.headers.get("content-disposition")).toMatch(
    /^attachment; filename="portyx-config-\d{4}-\d{2}-\d{2}\.json"$/,
  );
  const doc = (await res.json()) as ConfigExport;
  expect(doc.format).toBe("portyx-config");
  expect(doc.version).toBe(1);
  expect(doc.config).toEqual(JSON.parse(JSON.stringify(await store.read())));
});

test("export then import into an empty config dir gives an identical config", async () => {
  await seed();
  const doc = await exportDoc();

  const other = await mkdtemp(join(tmpdir(), "portyx-imp-empty-"));
  try {
    const target = build(other);
    const res = await target.app.request("/api/config/import", {
      method: "POST",
      headers: json,
      body: JSON.stringify(doc),
    });
    expect(res.status).toBe(200);
    const returned = (await res.json()) as PortyxConfig;
    // Everything but the backup folder, which stays this Mac's own (null here).
    const expected = { ...doc.config, settings: { ...doc.config.settings, backupDir: null } };
    expect(returned).toEqual(expected);
    // Persisted too: a fresh store reads the same thing from disk.
    expect(await new ConfigStore(other).read()).toEqual(expected);
  } finally {
    await rm(other, { recursive: true, force: true });
  }
});

test("import publishes a config SSE event", async () => {
  await seed();
  const doc = await exportDoc();
  events.length = 0;
  expect((await post("/api/config/import", doc)).status).toBe(200);
  expect(events).toContain("config");
});

test("a malformed or wrong-format import returns 400 and changes nothing", async () => {
  await seed();
  const before = await store.read();
  const doc = await exportDoc();

  const cases: unknown[] = [
    "{not json",
    [],
    { ...doc, format: "something-else" },
    { ...doc, version: 2 },
    { ...doc, version: "1" },
    { ...doc, config: "nope" },
    {
      ...doc,
      config: {
        ...doc.config,
        shortcuts: [{ id: "a", kind: "url", target: "javascript:alert(1)" }],
      },
    },
    { ...doc, config: { ...doc.config, settings: { ...doc.config.settings, theme: "blue" } } },
    {
      ...doc,
      config: { ...doc.config, services: [{ id: "a", port: 99999, autoDiscovered: false }] },
    },
    { format: "portyx-config", version: 1, config: {} },
    { ...doc, config: { settings: doc.config.settings, services: [] } },
    { ...doc, config: { settings: doc.config.settings, shortcuts: [] } },
  ];
  for (const bad of cases) {
    const res = await post("/api/config/import", bad as string);
    expect(res.status).toBe(400);
    const body = (await res.json()) as ImportErrorResponse;
    expect(body.code).toBe("invalid_config");
    expect(body.details.issues.length).toBeGreaterThan(0);
  }
  expect(await store.read()).toEqual(before);
  expect(await new ConfigStore(dir).read()).toEqual(before);
});

test("one bad entry rejects the whole document (nothing partial is written)", async () => {
  await seed();
  const before = await store.read();
  const doc = await exportDoc();
  doc.config.shortcuts = [
    ...doc.config.shortcuts,
    { id: "bad", kind: "url", target: "ftp://x", category: "G", pinned: false },
  ];
  const res = await post("/api/config/import", doc);
  expect(res.status).toBe(400);
  expect(((await res.json()) as ImportErrorResponse).details.issues.join()).toMatch(
    /shortcuts\[2\]/,
  );
  expect(await store.read()).toEqual(before);
});

test("an older export gets defaults for missing settings and unknown fields are dropped", async () => {
  const res = await post("/api/config/import", {
    format: "portyx-config",
    version: 1,
    exportedAt: "2026-01-01T00:00:00.000Z",
    extra: 1,
    config: {
      services: [],
      shortcuts: [
        {
          id: "k1",
          kind: "url",
          target: "https://example.com",
          category: "G",
          pinned: true,
          junk: 1,
        },
      ],
      settings: { theme: "light", mystery: true, location: { lat: 5, zip: "x" } },
    },
  });
  expect(res.status).toBe(200);
  const config = (await res.json()) as PortyxConfig;
  expect(config.settings.theme).toBe("light");
  expect(config.settings.showClockSweep).toBe(true);
  expect(config.settings.backupDir).toBeNull();
  expect(config.settings.location.lat).toBe(5);
  expect(config.settings.location.label).toBeTruthy();
  expect("mystery" in config.settings).toBe(false);
  expect(config.shortcuts[0]).toEqual({
    id: "k1",
    kind: "url",
    target: "https://example.com",
    category: "G",
    pinned: true,
  });
  expect(config.services).toEqual([]);
});

test("import refuses a body over 16 MB with 413 and writes nothing", async () => {
  const before = await store.read();
  const res = await post("/api/config/import", `{"pad":"${"x".repeat(16 * 1024 * 1024 + 10)}"}`);
  expect(res.status).toBe(413);
  expect(await store.read()).toEqual(before);
});

test("GET /backup reports the folder in use, count and last backup", async () => {
  await seed(); // seed chooses bkRoot
  await store.patchSettings({ backupDir: null });
  const def = (await (await app.request("/api/config/backup")).json()) as BackupStatus;
  expect(def.dir).toBe(join(dir, "backups"));
  expect(def.isDefault).toBe(true);
  await store.patchSettings({ backupDir: bkRoot });
  await backup.run();
  const status = (await (await app.request("/api/config/backup")).json()) as BackupStatus;
  expect(status.dir).toBe(bkRoot);
  expect(status.count).toBe(1);
  expect(status.lastBackupAt).toBeTruthy();
  expect(status.restore).toBeNull(); // config has data: not fresh
});

/** A fresh-config app (the new Mac) pointed at the shared backup folder. */
async function freshMac(): Promise<{ t: ReturnType<typeof build>; cleanup: () => Promise<void> }> {
  const other = await mkdtemp(join(tmpdir(), "portyx-imp-fresh-"));
  const t = build(other);
  await t.store.patchSettings({ backupDir: bkRoot });
  return { t, cleanup: () => rm(other, { recursive: true, force: true }) };
}

async function restoreFile(t: ReturnType<typeof build>): Promise<string> {
  const status = (await (await t.app.request("/api/config/backup")).json()) as BackupStatus;
  return status.restore?.file as string;
}

test("restore: 409 when the config is not fresh, nothing changes", async () => {
  await seed();
  await backup.run();
  const file = (await readdir(bkRoot))[0];
  const before = await store.read();
  expect((await post("/api/config/restore", { file })).status).toBe(409);
  expect(await store.read()).toEqual(before);
});

test("restore on a fresh config brings back the backed-up data and publishes config", async () => {
  await seed();
  await backup.run();
  const original = await store.read();

  const { t, cleanup } = await freshMac();
  try {
    const status = (await (await t.app.request("/api/config/backup")).json()) as BackupStatus;
    expect(status.restore).not.toBeNull();

    events.length = 0;
    const res = await t.app.request("/api/config/restore", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ file: status.restore?.file }),
    });
    expect(res.status).toBe(200);
    const restored = (await res.json()) as PortyxConfig;
    expect(restored.shortcuts).toEqual(original.shortcuts);
    expect(restored.services).toEqual(original.services);
    // This Mac keeps its own backup folder, not the file's.
    expect(restored.settings).toEqual({ ...original.settings, backupDir: bkRoot });
    expect(events).toContain("config");
    const after = (await (await t.app.request("/api/config/backup")).json()) as BackupStatus;
    expect(after.restore).toBeNull();
  } finally {
    await cleanup();
  }
});

test("restore takes exactly the named file and never another", async () => {
  await seed();
  await backup.run();
  const first = (await readdir(bkRoot)).sort()[0] as string;
  await store.addShortcut({
    kind: "url",
    target: "https://later.com",
    category: "G",
    pinned: false,
  });
  await backup.run();

  const { t, cleanup } = await freshMac();
  try {
    // The offer is the newest; asking for the older one restores the older one.
    const res = await post2(t, { file: first });
    expect(res.status).toBe(200);
    expect(((await res.json()) as PortyxConfig).shortcuts).toHaveLength(2);
  } finally {
    await cleanup();
  }
});

test("restore refuses bad names, unknown files and invalid files", async () => {
  await seed();
  await backup.run();
  const { t, cleanup } = await freshMac();
  try {
    for (const file of [
      "../x.json",
      "config-notes.json",
      "/etc/passwd",
      "",
      "sub/config-2026-10-31T12-00-00-000Z.json",
    ]) {
      expect((await post2(t, { file })).status).toBe(400);
    }
    expect((await post2(t, {})).status).toBe(400);
    expect((await post2(t, { file: "config-2001-01-01T00-00-00-000Z.json" })).status).toBe(404);
    await writeFile(join(bkRoot, "config-2030-01-01T00-00-00-000Z.json"), '{"format":"nope"}');
    const bad = await post2(t, { file: "config-2030-01-01T00-00-00-000Z.json" });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as ImportErrorResponse).code).toBe("invalid_config");
    expect((await t.store.read()).shortcuts).toEqual([]);
  } finally {
    await cleanup();
  }
});

async function post2(t: ReturnType<typeof build>, body: unknown): Promise<Response> {
  return t.app.request("/api/config/restore", {
    method: "POST",
    headers: json,
    body: JSON.stringify(body),
  });
}

test("import keeps this machine's backupDir and ignores the file's", async () => {
  await seed(); // store has backupDir = bkRoot
  const doc = await exportDoc();
  doc.config.settings.backupDir = "/somewhere/else";
  const res = await post("/api/config/import", doc);
  expect(res.status).toBe(200);
  expect(((await res.json()) as PortyxConfig).settings.backupDir).toBe(bkRoot);
  expect((await new ConfigStore(dir).read()).settings.backupDir).toBe(bkRoot);
});

test("a file whose backupDir is junk still imports: the field is ignored, not validated", async () => {
  await seed();
  const doc = await exportDoc();
  doc.config.settings.backupDir = "relative/../junk";
  expect((await post("/api/config/import", doc)).status).toBe(200);
});

test("import accepts searchHistory through the settings validation and rejects a non-boolean", async () => {
  await seed();
  const doc = await exportDoc();
  doc.config.settings.searchHistory = false;
  const res = await post("/api/config/import", doc);
  expect(res.status).toBe(200);
  expect(((await res.json()) as PortyxConfig).settings.searchHistory).toBe(false);
  (doc.config.settings as unknown as Record<string, unknown>).searchHistory = "no";
  expect((await post("/api/config/import", doc)).status).toBe(400);
});

test("export and import keep tabPriority, and import drops unknown targets and rejects a non-list", async () => {
  await seed();
  await store.patchSettings({ tabPriority: ["todos", "search"] });
  const doc = await exportDoc();
  expect(doc.config.settings.tabPriority).toEqual(["todos", "search"]);
  doc.config.settings.tabPriority = ["controls"];
  const res = await post("/api/config/import", doc);
  expect(res.status).toBe(200);
  expect(((await res.json()) as PortyxConfig).settings.tabPriority).toEqual(["controls"]);
  // An older backup may hold a retired target such as "weather": keep the known ones.
  (doc.config.settings as unknown as Record<string, unknown>).tabPriority = [
    "todos",
    "weather",
    "search",
    "todos",
  ];
  const old = await post("/api/config/import", doc);
  expect(old.status).toBe(200);
  expect(((await old.json()) as PortyxConfig).settings.tabPriority).toEqual(["todos", "search"]);
  (doc.config.settings as unknown as Record<string, unknown>).tabPriority = "search";
  expect((await post("/api/config/import", doc)).status).toBe(400);
});

test("import keeps this machine's wallpapersDir and accepts the file's background", async () => {
  await seed();
  await store.patchSettings({ wallpapersDir: "/Users/me/Pictures" });
  const doc = await exportDoc();
  doc.config.settings.wallpapersDir = "/somewhere/else";
  doc.config.settings.background = { mode: "color", gradient: "aurora", color: "#112233" };
  const res = await post("/api/config/import", doc);
  expect(res.status).toBe(200);
  const settings = ((await res.json()) as PortyxConfig).settings;
  expect(settings.wallpapersDir).toBe("/Users/me/Pictures");
  expect(settings.background).toEqual({ mode: "color", gradient: "aurora", color: "#112233" });
  expect((await new ConfigStore(dir).read()).settings.wallpapersDir).toBe("/Users/me/Pictures");
  (doc.config.settings as unknown as Record<string, unknown>).background = { mode: "video" };
  expect((await post("/api/config/import", doc)).status).toBe(400);
});

test("import ignores a junk wallpapersDir in the file", async () => {
  await seed();
  await store.patchSettings({ wallpapersDir: "/Users/me/Pictures" });
  const doc = await exportDoc();
  for (const junk of ["relative/x", "/a/../b", 5, "/a\0b"]) {
    (doc.config.settings as unknown as Record<string, unknown>).wallpapersDir = junk;
    const res = await post("/api/config/import", doc);
    expect(res.status).toBe(200);
    expect(((await res.json()) as PortyxConfig).settings.wallpapersDir).toBe("/Users/me/Pictures");
  }
});

test("import keeps the file's wallpaper only if this Mac's folder has it, else null", async () => {
  await seed();
  const wpDir = await mkdtemp(join(tmpdir(), "portyx-imp-wp-"));
  try {
    await writeFile(join(wpDir, "here.png"), "x");
    await store.patchSettings({ wallpapersDir: wpDir });
    const doc = await exportDoc();
    doc.config.settings.background = { mode: "image", gradient: "dusk", color: "#112233" };
    doc.config.settings.wallpaper = "here.png";
    let res = await post("/api/config/import", doc);
    expect(((await res.json()) as PortyxConfig).settings.wallpaper).toBe("here.png");
    doc.config.settings.wallpaper = "missing.png";
    res = await post("/api/config/import", doc);
    const settings = ((await res.json()) as PortyxConfig).settings;
    expect(settings.wallpaper).toBeNull();
    expect(settings.background).toEqual({ mode: "image", gradient: "dusk", color: "#112233" });
    expect((await new ConfigStore(dir).read()).settings.wallpaper).toBeNull();
  } finally {
    await rm(wpDir, { recursive: true, force: true });
  }
});

test("restore keeps the backup's wallpaper only if this Mac's folder has it, else null", async () => {
  await seed();
  await store.patchSettings({ wallpaper: "bk.png" });
  await backup.run();
  const wpDir = await mkdtemp(join(tmpdir(), "portyx-imp-wp-"));
  try {
    const { t, cleanup } = await freshMac();
    try {
      await t.store.patchSettings({ backupDir: bkRoot, wallpapersDir: wpDir });
      const res = await post2(t, { file: await restoreFile(t) });
      expect(((await res.json()) as PortyxConfig).settings.wallpaper).toBeNull();
    } finally {
      await cleanup();
    }
    await writeFile(join(wpDir, "bk.png"), "x");
    const { t: t2, cleanup: cleanup2 } = await freshMac();
    try {
      await t2.store.patchSettings({ backupDir: bkRoot, wallpapersDir: wpDir });
      const res = await post2(t2, { file: await restoreFile(t2) });
      expect(((await res.json()) as PortyxConfig).settings.wallpaper).toBe("bk.png");
    } finally {
      await cleanup2();
    }
  } finally {
    await rm(wpDir, { recursive: true, force: true });
  }
});

test("restore keeps this machine's wallpapersDir", async () => {
  await seed();
  await store.patchSettings({ wallpapersDir: "/Users/other/Pictures" });
  await backup.run();
  const { t, cleanup } = await freshMac();
  try {
    await t.store.patchSettings({ backupDir: bkRoot, wallpapersDir: "/Users/me/Pictures" });
    const res = await post2(t, { file: await restoreFile(t) });
    expect(((await res.json()) as PortyxConfig).settings.wallpapersDir).toBe("/Users/me/Pictures");
  } finally {
    await cleanup();
  }
});

test("restore keeps this machine's backupDir", async () => {
  await seed();
  await backup.run();
  const { t, cleanup } = await freshMac();
  try {
    await t.store.patchSettings({ backupDir: bkRoot });
    const res = await post2(t, { file: await restoreFile(t) });
    expect(((await res.json()) as PortyxConfig).settings.backupDir).toBe(bkRoot);
  } finally {
    await cleanup();
  }
});

test("restore checks freshness inside the store lock: a shortcut added meanwhile is not overwritten", async () => {
  await seed();
  await backup.run();
  const { t, cleanup } = await freshMac();
  try {
    const file = await restoreFile(t);
    // Race the add against the restore: whichever the lock runs first, no data is lost.
    const [restoreRes] = await Promise.all([
      post2(t, { file }),
      t.store.addShortcut({
        kind: "url",
        target: "https://race.com",
        category: "G",
        pinned: false,
      }),
    ]);
    const final = await t.store.read();
    if (restoreRes.status === 409) {
      expect(final.shortcuts.map((x) => x.target)).toEqual(["https://race.com"]);
    } else {
      expect(final.shortcuts.map((x) => x.target)).toContain("https://race.com");
    }
  } finally {
    await cleanup();
  }
});

test("import flushes a backup of the state it replaces", async () => {
  await seed(); // backup folder set, but no backup run yet
  const doc = await exportDoc();
  expect(await readdir(bkRoot)).toEqual([]);
  await post("/api/config/import", { ...doc, config: { ...doc.config, shortcuts: [] } });
  const files = await readdir(bkRoot);
  expect(files).toHaveLength(1);
  const saved = JSON.parse(await readFile(join(bkRoot, files[0] as string), "utf8"));
  expect(saved.config.shortcuts).toHaveLength(2); // the pre-import state
});

test("changing settings through the API ends up in the backup folder", async () => {
  const t = build(dir);
  const b = new BackupService(t.store, { validate: validateConfigExport, debounceMs: 20 });
  b.start();
  await t.store.addShortcut({ kind: "url", target: "https://a.com", category: "G", pinned: false });
  await t.app.request("/api/config", {
    method: "PATCH",
    headers: json,
    body: JSON.stringify({ backupDir: bkRoot, displayName: "Backed" }),
  });
  await Bun.sleep(200);
  b.stop();
  expect((await readdir(bkRoot)).length).toBeGreaterThanOrEqual(1);
});
