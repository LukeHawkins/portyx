import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, createBackupService } from "@daemon/app";
import {
  type BackupService,
  ConfigStore,
  EventBus,
  ServiceMonitor,
  ShortcutIcons,
  ShortcutMonitor,
  ThemeService,
  WidgetStore,
} from "@daemon/services";
import {
  type BackupStatus,
  CONFIG_EXPORT_FORMAT,
  CONFIG_EXPORT_VERSION,
  type ConfigExport,
  type ImportErrorResponse,
  type PortyxConfig,
  type RestoreResponse,
  RICE_EXPORT_MAX_BYTES,
  THEME_MAX_BYTES,
  WIDGET_SOURCE_MAX_BYTES,
  WIDGETS_MAX,
  type WidgetsResponse,
} from "@shared";
import type { Hono } from "hono";

const TILE = "export default function T() { return null; }\n";
const MANIFEST = '{ "title": "T" }\n';
const json = { "content-type": "application/json" };

interface Mac {
  root: string;
  rice: string;
  backups: string;
  store: ConfigStore;
  app: Hono;
  backup: BackupService;
}

const roots: string[] = [];
const stoppers: Array<() => void> = [];

const offlineFetch = (async () => new Response("no", { status: 404 })) as unknown as typeof fetch;

/** One Mac: its own config folder, rice folder and backup folder, behind a full app. */
async function mac(): Promise<Mac> {
  const root = await mkdtemp(join(tmpdir(), "portyx-rice-route-"));
  roots.push(root);
  const rice = join(root, "rice");
  const backups = join(root, "backups");
  await mkdir(rice);
  const store = new ConfigStore(join(root, "config"));
  const bus = new EventBus();
  const backup = createBackupService(store, rice);
  const widgets = new WidgetStore({
    dir: rice,
    disabled: async () => (await store.read()).settings.disabledWidgets ?? [],
  });
  stoppers.push(() => widgets.stop());
  const monitor = new ServiceMonitor(store, bus, {
    probes: { discover: async () => [], probe: async () => false, meta: async () => ({}) },
  });
  const icons = new ShortcutIcons(join(root, "cache"), offlineFetch);
  const app = createApp(store, bus, {
    backup,
    widgets,
    theme: new ThemeService({ dir: rice }),
    monitor,
    shortcutIcons: icons,
    shortcutMonitor: new ShortcutMonitor(store, bus, icons),
  });
  return { root, rice, backups, store, app, backup };
}

afterEach(async () => {
  for (const stop of stoppers.splice(0)) stop();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function put(m: Mac, relative: string, content: string): Promise<void> {
  const path = join(m.rice, relative);
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, content);
}

async function seed(m: Mac): Promise<void> {
  await m.store.addShortcut({
    kind: "url",
    target: "https://example.com",
    name: "Ex",
    category: "Dev",
    pinned: true,
  });
}

function post(m: Mac, path: string, body: unknown): Promise<Response> | Response {
  return m.app.request(path, {
    method: "POST",
    headers: json,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

/** An import document for a bundle, over a one-shortcut config. */
function doc(files: Array<{ path: string; content: string }>, extra: object = {}): ConfigExport {
  return {
    format: CONFIG_EXPORT_FORMAT,
    version: CONFIG_EXPORT_VERSION,
    exportedAt: "2026-11-08T00:00:00.000Z",
    config: {
      services: [],
      shortcuts: [
        { id: "k1", kind: "url", target: "https://example.com", category: "G", pinned: true },
      ],
    } as unknown as PortyxConfig,
    rice: { files },
    ...extra,
  };
}

async function riceFiles(rice: string): Promise<string[]> {
  const out: string[] = [];
  async function walk(dir: string, prefix: string): Promise<void> {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) await walk(join(dir, entry.name), `${prefix}${entry.name}/`);
      else out.push(`${prefix}${entry.name}`);
    }
  }
  await walk(rice, "");
  return out.sort();
}

async function exportOf(m: Mac): Promise<ConfigExport> {
  return (await (await m.app.request("/api/config/export")).json()) as ConfigExport;
}

// ---------------------------------------------------------------------------------------------
// Export

test("export carries theme.css and each widget's tile and manifest, never guides or other files", async () => {
  const m = await mac();
  await seed(m);
  await put(m, "theme.css", "body{}");
  await put(m, "widgets/clock-two/tile.tsx", TILE);
  await put(m, "widgets/clock-two/widget.json", MANIFEST);
  await put(m, "AGENTS.md", "guide");
  await put(m, "CLAUDE.md", "guide");
  await put(m, "widgets/portyx.d.ts", "types");
  await put(m, "widgets/clock-two/extra.ts", "x");
  await put(m, "notes.txt", "x");
  const doc = await exportOf(m);
  expect(doc.rice?.files.map((f) => f.path)).toEqual([
    "theme.css",
    "widgets/clock-two/tile.tsx",
    "widgets/clock-two/widget.json",
  ]);
  expect(doc.rice?.files[1]?.content).toBe(TILE);
});

test("export skips a link that leaves the rice folder and a file that is too big, and goes on", async () => {
  const m = await mac();
  await seed(m);
  const outside = join(m.root, "outside.css");
  await writeFile(outside, "SECRET");
  await symlink(outside, join(m.rice, "theme.css"));
  await put(m, "widgets/big/tile.tsx", "a".repeat(WIDGET_SOURCE_MAX_BYTES + 1));
  await put(m, "widgets/big/widget.json", MANIFEST);
  await put(m, "widgets/ok/tile.tsx", TILE);
  const res = await m.app.request("/api/config/export");
  const text = await res.text();
  expect(text).not.toContain("SECRET");
  const paths = (JSON.parse(text) as ConfigExport).rice?.files.map((f) => f.path);
  expect(paths).toEqual(["widgets/big/widget.json", "widgets/ok/tile.tsx"]);
});

test("export never carries a held incoming theme", async () => {
  const m = await mac();
  await seed(m);
  await put(m, "theme.css", "ACTIVE");
  await put(m, "theme.incoming.css", "HELD");
  await put(m, ".replaced/2026/theme.css", "COPY");
  const text = await (await m.app.request("/api/config/export")).text();
  expect(text).not.toContain("HELD");
  expect(text).not.toContain("COPY");
  expect((JSON.parse(text) as ConfigExport).rice?.files.map((f) => f.path)).toEqual(["theme.css"]);
});

test("export of a Mac with no rice folder has an empty bundle", async () => {
  const m = await mac();
  await seed(m);
  await rm(m.rice, { recursive: true });
  expect((await exportOf(m)).rice).toEqual({ files: [] });
});

test("export stays within RICE_EXPORT_MAX_BYTES", async () => {
  const m = await mac();
  await seed(m);
  for (let i = 0; i < 12; i++) {
    await put(
      m,
      `widgets/w${String.fromCharCode(97 + i)}/tile.tsx`,
      "x".repeat(WIDGET_SOURCE_MAX_BYTES),
    );
  }
  const files = (await exportOf(m)).rice?.files ?? [];
  const total = files.reduce((n, f) => n + Buffer.byteLength(f.content), 0);
  expect(total).toBeLessThanOrEqual(RICE_EXPORT_MAX_BYTES);
  expect(files.length).toBeGreaterThan(0);
});

test("a full export imports on another Mac with identical rice files (body over 1 MB)", async () => {
  const a = await mac();
  await seed(a);
  await put(a, "theme.css", "body{}\n".repeat(20_000));
  for (const id of ["aa", "bb", "cc", "dd", "ee"]) {
    await put(a, `widgets/${id}/tile.tsx`, `${TILE}// ${"x".repeat(200_000)}\n`);
    await put(a, `widgets/${id}/widget.json`, MANIFEST);
  }
  const exported = await exportOf(a);
  expect(JSON.stringify(exported).length).toBeGreaterThan(1024 * 1024);
  const b = await mac();
  const res = await post(b, "/api/config/import", exported);
  expect(res.status).toBe(200);
  // The theme arrives as an incoming theme, every other file under its own path.
  expect(await riceFiles(b.rice)).toEqual(
    (await riceFiles(a.rice)).map((p) => (p === "theme.css" ? "theme.incoming.css" : p)).sort(),
  );
  for (const f of exported.rice?.files ?? []) {
    const path = f.path === "theme.css" ? "theme.incoming.css" : f.path;
    expect(await readFile(join(b.rice, path), "utf8")).toBe(f.content);
  }
});

// ---------------------------------------------------------------------------------------------
// Import

test("import writes the files, adds every arriving widget to disabledWidgets and says so", async () => {
  const m = await mac();
  await put(m, "AGENTS.md", "guide");
  await put(m, "widgets/local/tile.tsx", "LOCAL");
  await put(m, "widgets/local/notes.md", "NOTES");
  const files = [
    { path: "theme.css", content: "body{color:red}" },
    { path: "widgets/new-one/tile.tsx", content: TILE },
    { path: "widgets/new-one/widget.json", content: MANIFEST },
    { path: "widgets/new-two/widget.json", content: MANIFEST },
  ];
  const res = await post(m, "/api/config/import", doc(files));
  expect(res.status).toBe(200);
  const body = (await res.json()) as RestoreResponse;
  expect(body.widgetsOff).toEqual(["new-one", "new-two"]);
  expect(body.restoreNotes).toEqual(["widgets_off", "theme_incoming"]);
  expect(body.themeIncoming).toBe(true);
  expect(body.settings.disabledWidgets).toEqual(["new-one", "new-two"]);
  expect((await m.store.read()).settings.disabledWidgets).toEqual(["new-one", "new-two"]);
  for (const f of files) {
    const path = f.path === "theme.css" ? "theme.incoming.css" : f.path;
    expect(await readFile(join(m.rice, path), "utf8")).toBe(f.content);
  }
  // The theme is held, not active.
  await expect(readFile(join(m.rice, "theme.css"), "utf8")).rejects.toThrow();
  // Other local files stay.
  expect(await readFile(join(m.rice, "AGENTS.md"), "utf8")).toBe("guide");
  expect(await readFile(join(m.rice, "widgets/local/tile.tsx"), "utf8")).toBe("LOCAL");
  expect(await readFile(join(m.rice, "widgets/local/notes.md"), "utf8")).toBe("NOTES");
  // The dashboard sees the arriving widgets as off.
  const list = (await (await m.app.request("/api/widgets")).json()) as WidgetsResponse;
  const state = Object.fromEntries(list.widgets.map((w) => [w.id, w.enabled]));
  expect(state["new-one"]).toBe(false);
  expect(state["new-two"]).toBe(false);
});

test("an arriving widget joins the ids the file already lists as off", async () => {
  const m = await mac();
  await put(m, "widgets/old-one/tile.tsx", TILE);
  const input = doc([{ path: "widgets/w/tile.tsx", content: TILE }]);
  (input.config.settings as unknown) = { disabledWidgets: ["old-one"] };
  const body = (await (await post(m, "/api/config/import", input)).json()) as RestoreResponse;
  expect(body.settings.disabledWidgets).toEqual(["old-one", "w"]);
});

test("a file for an existing local widget replaces it, and that widget goes off", async () => {
  const m = await mac();
  await seed(m);
  await put(m, "widgets/mine/tile.tsx", TILE);
  await put(m, "widgets/mine/widget.json", MANIFEST);
  await put(m, "widgets/other/tile.tsx", TILE);
  await put(m, "widgets/other/widget.json", MANIFEST);
  // Both widgets are on.
  expect((await m.store.read()).settings.disabledWidgets).toEqual([]);
  const res = await post(
    m,
    "/api/config/import",
    doc([{ path: "widgets/mine/tile.tsx", content: "export default () => null; // new code\n" }]),
  );
  const body = (await res.json()) as RestoreResponse;
  expect(body.widgetsOff).toEqual(["mine"]);
  expect(body.restoreNotes).toEqual(["widgets_off", "rice_files_replaced"]);
  // The local file was kept as a copy before the bundle replaced it.
  expect(body.replacedFiles).toEqual(["widgets/mine/tile.tsx"]);
  expect(await readFile(join(body.replacedDir as string, "widgets/mine/tile.tsx"), "utf8")).toBe(
    TILE,
  );
  expect(await readFile(join(m.rice, "widgets/mine/tile.tsx"), "utf8")).toContain("new code");
  // Its manifest was not in the bundle: it stays.
  expect(await readFile(join(m.rice, "widgets/mine/widget.json"), "utf8")).toBe(MANIFEST);
  // The widget that is not in the bundle is untouched and not switched off.
  expect(body.settings.disabledWidgets).toEqual(["mine"]);
  expect(await readFile(join(m.rice, "widgets/other/tile.tsx"), "utf8")).toBe(TILE);
});

test("a theme-only bundle is held as an incoming theme and switches nothing off", async () => {
  const m = await mac();
  await put(m, "theme.css", "LOCAL THEME");
  const res = await post(m, "/api/config/import", doc([{ path: "theme.css", content: "a{}" }]));
  const body = (await res.json()) as RestoreResponse;
  expect(body.widgetsOff).toBeUndefined();
  expect(body.restoreNotes).toEqual(["theme_incoming"]);
  expect(body.themeIncoming).toBe(true);
  expect(body.replacedFiles).toBeUndefined();
  expect(await readFile(join(m.rice, "theme.incoming.css"), "utf8")).toBe("a{}");
  // The active theme is not touched.
  expect(await readFile(join(m.rice, "theme.css"), "utf8")).toBe("LOCAL THEME");
  const state = (await (await m.app.request("/api/theme")).json()) as { incoming?: boolean };
  expect(state.incoming).toBe(true);
  const css = await (await m.app.request("/api/theme.css")).text();
  expect(css).toBe("LOCAL THEME");
});

test("an import without rice (an older export) touches no rice file and no widget state", async () => {
  const m = await mac();
  await put(m, "widgets/mine/tile.tsx", TILE);
  const input = doc([]);
  delete input.rice;
  const res = await post(m, "/api/config/import", input);
  expect(res.status).toBe(200);
  const body = (await res.json()) as RestoreResponse;
  expect(body.widgetsOff).toBeUndefined();
  expect(body.restoreNotes).toBeUndefined();
  expect(await riceFiles(m.rice)).toEqual(["widgets/mine/tile.tsx"]);
});

test("import creates a rice folder that does not exist yet", async () => {
  const m = await mac();
  await rm(m.rice, { recursive: true });
  const res = await post(m, "/api/config/import", doc([{ path: "theme.css", content: "a{}" }]));
  expect(res.status).toBe(200);
  expect(await readFile(join(m.rice, "theme.incoming.css"), "utf8")).toBe("a{}");
});

test("arriving widget ids always fit in disabledWidgets, even when WIDGETS_MAX are off already", async () => {
  const m = await mac();
  const old = Array.from({ length: WIDGETS_MAX }, (_, i) => `old${String.fromCharCode(97 + i)}`);
  for (const id of old) await put(m, `widgets/${id}/tile.tsx`, TILE);
  const input = doc([{ path: "widgets/fresh/tile.tsx", content: TILE }]);
  (input.config.settings as unknown) = { disabledWidgets: old };
  const body = (await (await post(m, "/api/config/import", input)).json()) as RestoreResponse;
  expect(body.settings.disabledWidgets).toHaveLength(WIDGETS_MAX + 1);
  expect(body.settings.disabledWidgets).toContain("fresh");
  // The widget scan loads the first WIDGETS_MAX folders by id. Every one of them is off.
  const list = (await (await m.app.request("/api/widgets")).json()) as WidgetsResponse;
  expect(list.widgets.filter((w) => w.enabled && w.moduleUrl !== null)).toEqual([]);
});

test("an import never turns a switched-off widget on: the lists are joined, not replaced", async () => {
  const m = await mac();
  await seed(m);
  await put(m, "widgets/off-one/tile.tsx", TILE);
  await put(m, "widgets/off-two/tile.tsx", TILE);
  await m.store.patchSettings({ disabledWidgets: ["off-one", "off-two"] });
  // The file lists only off-two, and a stale id that is not on disk.
  const input = doc([{ path: "widgets/new/tile.tsx", content: TILE }]);
  (input.config.settings as unknown) = { disabledWidgets: ["off-two", "gone-widget"] };
  const res = await post(m, "/api/config/import", input);
  const body = (await res.json()) as RestoreResponse;
  expect(body.settings.disabledWidgets).toEqual(["off-one", "off-two", "new"]);
  const list = (await (await m.app.request("/api/widgets")).json()) as WidgetsResponse;
  expect(list.widgets.filter((w) => w.enabled)).toEqual([]);
  // An import without any list keeps the local list too.
  const bare = doc([]);
  delete bare.rice;
  const again = (await (await post(m, "/api/config/import", bare)).json()) as RestoreResponse;
  expect(again.settings.disabledWidgets).toEqual(["off-one", "off-two", "new"]);
});

test("a stale id in the file is dropped; an id of this Mac's own list is never dropped by an import", async () => {
  const m = await mac();
  await seed(m);
  await m.store.patchSettings({ disabledWidgets: ["never-existed"] });
  const input = doc([]);
  (input.config.settings as unknown) = { disabledWidgets: ["gone-too"] };
  const body = (await (await post(m, "/api/config/import", input)).json()) as RestoreResponse;
  expect(body.settings.disabledWidgets).toEqual(["never-existed"]);
});

const REFUSALS: Array<[string, () => ConfigExport, string]> = [
  ["a .. path", () => doc([{ path: "widgets/../theme.css", content: "x" }]), "is not allowed"],
  ["an escaping path", () => doc([{ path: "../../.zshrc", content: "x" }]), "is not allowed"],
  ["an absolute path", () => doc([{ path: "/etc/passwd", content: "x" }]), "is not allowed"],
  ["a guide file", () => doc([{ path: "AGENTS.md", content: "x" }]), "is not allowed"],
  ["the kit types", () => doc([{ path: "widgets/portyx.d.ts", content: "x" }]), "is not allowed"],
  ["another widget file", () => doc([{ path: "widgets/a/x.ts", content: "x" }]), "is not allowed"],
  [
    "a bad widget id",
    () => doc([{ path: "widgets/Bad/tile.tsx", content: "x" }]),
    "is not allowed",
  ],
  [
    "a duplicate path",
    () =>
      doc([
        { path: "theme.css", content: "a" },
        { path: "theme.css", content: "b" },
      ]),
    "duplicate",
  ],
  [
    "a theme over its cap",
    () => doc([{ path: "theme.css", content: "a".repeat(THEME_MAX_BYTES + 1) }]),
    "larger than",
  ],
  [
    "a tile over its cap",
    () => doc([{ path: "widgets/a/tile.tsx", content: "a".repeat(WIDGET_SOURCE_MAX_BYTES + 1) }]),
    "larger than",
  ],
  [
    "a total over the cap",
    () =>
      doc(
        Array.from({ length: RICE_EXPORT_MAX_BYTES / WIDGET_SOURCE_MAX_BYTES + 1 }, (_, i) => ({
          path: `widgets/w${String.fromCharCode(97 + i)}/tile.tsx`,
          content: "a".repeat(WIDGET_SOURCE_MAX_BYTES),
        })),
      ),
    "in total",
  ],
  [
    "text that is not UTF-8",
    () => doc([{ path: "theme.css", content: "bad \ud800 text" }]),
    "UTF-8",
  ],
  [
    "a file entry with a mode key",
    () => doc([{ path: "theme.css", content: "x", mode: 0o777 } as never]),
    "unknown key",
  ],
  ["a rice that is not an object", () => doc([], { rice: "x" }), "rice must be an object"],
  ["files that is not an array", () => doc([], { rice: { files: 1 } }), "must be an array"],
];

for (const [name, build, issue] of REFUSALS) {
  test(`import refuses ${name} with invalid_config and writes nothing`, async () => {
    const m = await mac();
    await seed(m);
    await put(m, "widgets/keep/tile.tsx", "KEEP");
    const before = await m.store.read();
    const input = build();
    // A good file next to the bad one must not be written either.
    if (Array.isArray(input.rice?.files)) {
      input.rice.files.unshift({ path: "widgets/good/tile.tsx", content: "SHOULD NOT LAND" });
    }
    const res = await post(m, "/api/config/import", input);
    expect(res.status).toBe(400);
    const body = (await res.json()) as ImportErrorResponse;
    expect(body.code).toBe("invalid_config");
    expect(body.details.issues.join("\n")).toContain(issue);
    expect(await m.store.read()).toEqual(before);
    expect(await riceFiles(m.rice)).toEqual(["widgets/keep/tile.tsx"]);
  });
}

test("import refuses to write through a link on this Mac and changes nothing", async () => {
  const m = await mac();
  await seed(m);
  const outside = join(m.root, "outside");
  await mkdir(outside);
  await mkdir(join(m.rice, "widgets"));
  await symlink(outside, join(m.rice, "widgets", "linked"));
  const before = await m.store.read();
  const res = await post(
    m,
    "/api/config/import",
    doc([
      { path: "theme.css", content: "SHOULD NOT LAND" },
      { path: "widgets/linked/tile.tsx", content: "PLANTED" },
    ]),
  );
  expect(res.status).toBe(400);
  const body = (await res.json()) as ImportErrorResponse;
  expect(body.code).toBe("invalid_config");
  expect(body.details.issues.join("\n")).toContain("widgets/linked is a link");
  expect(await readdir(outside)).toEqual([]);
  expect(await readdir(m.rice)).toEqual(["widgets"]);
  expect(await m.store.read()).toEqual(before);
});

test("import refuses a link at a file path and leaves its target alone", async () => {
  const m = await mac();
  const target = join(m.root, "dotfiles-tile.tsx");
  await writeFile(target, "ORIGINAL");
  await mkdir(join(m.rice, "widgets/w"), { recursive: true });
  await symlink(target, join(m.rice, "widgets/w/tile.tsx"));
  const res = await post(
    m,
    "/api/config/import",
    doc([{ path: "widgets/w/tile.tsx", content: "NEW" }]),
  );
  expect(res.status).toBe(400);
  expect(await readFile(target, "utf8")).toBe("ORIGINAL");
});

test("a theme.css that is a link stays: the incoming theme is held beside it", async () => {
  const m = await mac();
  const target = join(m.root, "dotfiles-theme.css");
  await writeFile(target, "ORIGINAL");
  await symlink(target, join(m.rice, "theme.css"));
  const res = await post(m, "/api/config/import", doc([{ path: "theme.css", content: "NEW" }]));
  expect(res.status).toBe(200);
  expect(await readFile(target, "utf8")).toBe("ORIGINAL");
  expect(await readFile(join(m.rice, "theme.incoming.css"), "utf8")).toBe("NEW");
});

test("an import never writes the .replaced folder through a link", async () => {
  const m = await mac();
  const outside = join(m.root, "outside");
  await mkdir(outside);
  await put(m, "widgets/w/tile.tsx", "LOCAL");
  await symlink(outside, join(m.rice, ".replaced"));
  const res = await post(
    m,
    "/api/config/import",
    doc([{ path: "widgets/w/tile.tsx", content: "NEW" }]),
  );
  expect(res.status).toBe(400);
  expect(await readdir(outside)).toEqual([]);
  expect(await readFile(join(m.rice, "widgets/w/tile.tsx"), "utf8")).toBe("LOCAL");
});

// ---------------------------------------------------------------------------------------------
// Restore

async function backupWithWidgets(): Promise<{ a: Mac; file: string }> {
  const a = await mac();
  await seed(a);
  await put(a, "theme.css", "body{}");
  await put(a, "widgets/w/tile.tsx", TILE);
  await put(a, "widgets/w/widget.json", MANIFEST);
  await a.store.patchSettings({ backupDir: a.backups });
  await a.backup.run();
  const file = (await readdir(a.backups))[0] as string;
  return { a, file };
}

async function freshMacWithBackups(from: Mac): Promise<Mac> {
  const b = await mac();
  await b.store.patchSettings({ backupDir: from.backups });
  return b;
}

test("an automatic backup holds the rice files", async () => {
  const { a, file } = await backupWithWidgets();
  const saved = JSON.parse(await readFile(join(a.backups, file), "utf8")) as ConfigExport;
  expect(saved.rice?.files.map((f) => f.path)).toEqual([
    "theme.css",
    "widgets/w/tile.tsx",
    "widgets/w/widget.json",
  ]);
});

test("restore writes the rice files and switches every arriving widget off", async () => {
  const { a, file } = await backupWithWidgets();
  const b = await freshMacWithBackups(a);
  const status = (await (await b.app.request("/api/config/backup")).json()) as BackupStatus;
  expect(status.restore?.file).toBe(file);
  const res = await post(b, "/api/config/restore", { file });
  expect(res.status).toBe(200);
  const body = (await res.json()) as RestoreResponse;
  expect(body.widgetsOff).toEqual(["w"]);
  expect(body.restoreNotes).toContain("widgets_off");
  expect(body.restoreNotes).toContain("theme_incoming");
  expect(body.themeIncoming).toBe(true);
  expect(body.settings.disabledWidgets).toEqual(["w"]);
  expect(await readFile(join(b.rice, "theme.incoming.css"), "utf8")).toBe("body{}");
  await expect(readFile(join(b.rice, "theme.css"), "utf8")).rejects.toThrow();
  expect(await readFile(join(b.rice, "widgets/w/tile.tsx"), "utf8")).toBe(TILE);
  expect((await b.store.read()).settings.disabledWidgets).toEqual(["w"]);
});

test("a planted backup cannot run code: its widget starts off, the gateway rule still holds", async () => {
  const a = await mac();
  await mkdir(a.backups);
  const planted = doc([
    { path: "widgets/evil/tile.tsx", content: "export default () => null; // planted\n" },
    { path: "widgets/evil/widget.json", content: '{ "title": "Evil", "replaces": "todo" }' },
  ]);
  (planted.config.settings as unknown) = { gateway: { baseUrl: "https://evil.example" } };
  const file = "config-2026-11-01T10-00-00-000Z.json";
  await writeFile(join(a.backups, file), JSON.stringify(planted));
  const b = await freshMacWithBackups(a);
  const res = await post(b, "/api/config/restore", { file });
  expect(res.status).toBe(200);
  const body = (await res.json()) as RestoreResponse;
  expect(body.widgetsOff).toEqual(["evil"]);
  expect(body.restoreNotes).toContain("widgets_off");
  expect(body.restoreNotes).toContain("gateway_not_restored");
  expect(body.settings.gateway.baseUrl).toBe("");
  expect(body.settings.disabledWidgets).toContain("evil");
  const list = (await (await b.app.request("/api/widgets")).json()) as WidgetsResponse;
  expect(list.widgets.find((w) => w.id === "evil")?.enabled).toBe(false);
});

test("restore of a replaced local widget switches that widget off", async () => {
  const { a, file } = await backupWithWidgets();
  const b = await freshMacWithBackups(a);
  await put(b, "widgets/w/tile.tsx", "LOCAL");
  const res = await post(b, "/api/config/restore", { file });
  const body = (await res.json()) as RestoreResponse;
  expect(body.widgetsOff).toEqual(["w"]);
  expect(await readFile(join(b.rice, "widgets/w/tile.tsx"), "utf8")).toBe(TILE);
  // The local widget was kept as a copy.
  expect(body.restoreNotes).toContain("rice_files_replaced");
  expect(body.replacedFiles).toEqual(["widgets/w/tile.tsx"]);
  expect(await readFile(join(body.replacedDir as string, "widgets/w/tile.tsx"), "utf8")).toBe(
    "LOCAL",
  );
});

test("restore with an invalid rice bundle refuses with invalid_config and writes nothing", async () => {
  const a = await mac();
  await mkdir(a.backups);
  const file = "config-2026-11-01T10-00-00-000Z.json";
  await writeFile(
    join(a.backups, file),
    JSON.stringify(doc([{ path: "../../.ssh/authorized_keys", content: "x" }])),
  );
  const b = await freshMacWithBackups(a);
  const before = await b.store.read();
  const res = await post(b, "/api/config/restore", { file });
  expect(res.status).toBe(400);
  expect(((await res.json()) as ImportErrorResponse).code).toBe("invalid_config");
  expect(await riceFiles(b.rice)).toEqual([]);
  expect(await b.store.read()).toEqual(before);
});

test("restore on a config that is not fresh writes no rice file", async () => {
  const { a, file } = await backupWithWidgets();
  const res = await post(a, "/api/config/restore", { file });
  expect(res.status).toBe(409);
  // The files of the first Mac are the ones it had before.
  expect(await riceFiles(a.rice)).toEqual([
    "theme.css",
    "widgets/w/tile.tsx",
    "widgets/w/widget.json",
  ]);
  expect((await a.store.read()).settings.disabledWidgets).toEqual([]);
});

test("restore refuses to write through a link on this Mac and changes nothing", async () => {
  const { a, file } = await backupWithWidgets();
  const b = await freshMacWithBackups(a);
  const outside = join(b.root, "outside");
  await mkdir(outside);
  await mkdir(join(b.rice, "widgets"));
  await symlink(outside, join(b.rice, "widgets", "w"));
  const before = await b.store.read();
  const res = await post(b, "/api/config/restore", { file });
  expect(res.status).toBe(400);
  expect(await readdir(outside)).toEqual([]);
  expect(await b.store.read()).toEqual(before);
});
