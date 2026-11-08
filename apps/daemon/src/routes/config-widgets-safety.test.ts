import { afterEach, expect, test } from "bun:test";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, createBackupService } from "@daemon/app";
import {
  ConfigStore,
  EventBus,
  ServiceMonitor,
  ShortcutIcons,
  ShortcutMonitor,
  ThemeService,
  WidgetStore,
} from "@daemon/services";
import {
  CONFIG_EXPORT_FORMAT,
  CONFIG_EXPORT_VERSION,
  type ConfigExport,
  type PortyxConfig,
  type RestoreResponse,
  WIDGETS_MAX,
  type WidgetsResponse,
} from "@shared";
import type { Hono } from "hono";

/**
 * A widget must never turn on without a click (R2-D items 1, 3 and 6): the off list keeps every
 * id of a folder on disk, a read error never prunes it, and the held theme rules.
 */

const TILE = "export default function T() { return null; }\n";
const MANIFEST = '{ "title": "T" }\n';
const json = { "content-type": "application/json" };

interface Mac {
  root: string;
  rice: string;
  store: ConfigStore;
  app: Hono;
  theme: ThemeService;
}

const roots: string[] = [];
const stoppers: Array<() => void> = [];
const offlineFetch = (async () => new Response("no", { status: 404 })) as unknown as typeof fetch;

async function mac(): Promise<Mac> {
  const root = await mkdtemp(join(tmpdir(), "portyx-widgets-safety-"));
  roots.push(root);
  const rice = join(root, "rice");
  await mkdir(rice);
  const store = new ConfigStore(join(root, "config"));
  const bus = new EventBus();
  const widgets = new WidgetStore({
    dir: rice,
    disabled: async () => (await store.read()).settings.disabledWidgets ?? [],
  });
  stoppers.push(() => widgets.stop());
  const monitor = new ServiceMonitor(store, bus, {
    probes: { discover: async () => [], probe: async () => false, meta: async () => ({}) },
  });
  const icons = new ShortcutIcons(join(root, "cache"), offlineFetch);
  const theme = new ThemeService({ dir: rice });
  const app = createApp(store, bus, {
    backup: createBackupService(store, rice),
    widgets,
    theme,
    monitor,
    shortcutIcons: icons,
    shortcutMonitor: new ShortcutMonitor(store, bus, icons),
  });
  await store.addShortcut({
    kind: "url",
    target: "https://example.com",
    name: "Ex",
    category: "Dev",
    pinned: true,
  });
  return { root, rice, store, app, theme };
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

async function widget(m: Mac, id: string): Promise<void> {
  await put(m, `widgets/${id}/tile.tsx`, TILE);
  await put(m, `widgets/${id}/widget.json`, MANIFEST);
}

const post = (m: Mac, path: string, body: unknown) =>
  m.app.request(path, { method: "POST", headers: json, body: JSON.stringify(body) });

function doc(files: Array<{ path: string; content: string }>): ConfigExport {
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
  };
}

const ids = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${prefix}${String.fromCharCode(97 + i)}`);

/** The ids a fresh widget scan (as after a daemon restart) turns on. */
async function onAfterRestart(m: Mac): Promise<string[]> {
  const scan = new WidgetStore({
    dir: m.rice,
    disabled: async () => (await m.store.read()).settings.disabledWidgets ?? [],
  });
  stoppers.push(() => scan.stop());
  const res: WidgetsResponse = await scan.response();
  return res.widgets.filter((w) => w.enabled && w.moduleUrl !== null).map((w) => w.id);
}

test("a full off list plus an arriving widget that sorts first: deleting it turns nothing on", async () => {
  const m = await mac();
  const old = ids("old", WIDGETS_MAX);
  for (const id of old) await widget(m, id);
  await m.store.patchSettings({ disabledWidgets: old });
  const input = doc([
    { path: "widgets/fresh/tile.tsx", content: TILE },
    { path: "widgets/fresh/widget.json", content: MANIFEST },
  ]);
  const body = (await (await post(m, "/api/config/import", input)).json()) as RestoreResponse;
  expect([...(body.settings.disabledWidgets ?? [])].sort()).toEqual([...old, "fresh"].sort());
  await rm(join(m.rice, "widgets/fresh"), { recursive: true });
  // The scan now reaches `oldx` (the 25th). It must still be off.
  expect(await onAfterRestart(m)).toEqual([]);
});

test("arriving widgets beyond WIDGETS_MAX are all listed as off", async () => {
  const m = await mac();
  const mine = ids("a", 20);
  for (const id of mine) await widget(m, id);
  const arriving = ids("z", 10);
  const input = doc(
    arriving.flatMap((id) => [
      { path: `widgets/${id}/tile.tsx`, content: TILE },
      { path: `widgets/${id}/widget.json`, content: MANIFEST },
    ]),
  );
  const body = (await (await post(m, "/api/config/import", input)).json()) as RestoreResponse;
  for (const id of arriving) expect(body.settings.disabledWidgets).toContain(id);
  for (const id of mine.slice(0, 6)) await rm(join(m.rice, "widgets", id), { recursive: true });
  const on = await onAfterRestart(m);
  expect(on.filter((id) => id.startsWith("z"))).toEqual([]);
});

test("an import while the rice folder is away keeps every off switch of this Mac", async () => {
  const m = await mac();
  await widget(m, "secret");
  await m.store.patchSettings({ disabledWidgets: ["secret"] });
  const bare = doc([]);
  delete bare.rice;
  await rename(m.rice, `${m.rice}.away`);
  const body = (await (await post(m, "/api/config/import", bare)).json()) as RestoreResponse;
  await rename(`${m.rice}.away`, m.rice);
  expect(body.settings.disabledWidgets).toEqual(["secret"]);
});

test("an import while widgets/ is a link keeps every off switch of this Mac", async () => {
  const m = await mac();
  await m.store.patchSettings({ disabledWidgets: ["secret"] });
  await mkdir(join(m.root, "elsewhere"));
  await symlink(join(m.root, "elsewhere"), join(m.rice, "widgets"));
  const bare = doc([]);
  delete bare.rice;
  const body = (await (await post(m, "/api/config/import", bare)).json()) as RestoreResponse;
  expect(body.settings.disabledWidgets).toEqual(["secret"]);
});

test("importing an identical theme does not hold it as incoming", async () => {
  const m = await mac();
  await put(m, "theme.css", "a{color:red}");
  const exported = (await (await m.app.request("/api/config/export")).json()) as ConfigExport;
  const body = (await (await post(m, "/api/config/import", exported)).json()) as RestoreResponse;
  expect(body.themeIncoming).toBeUndefined();
  expect(body.restoreNotes ?? []).not.toContain("theme_incoming");
  expect((await readdir(m.rice)).includes("theme.incoming.css")).toBe(false);
  // A different theme is still held.
  const other = doc([{ path: "theme.css", content: "a{color:blue}" }]);
  const held = (await (await post(m, "/api/config/import", other)).json()) as RestoreResponse;
  expect(held.themeIncoming).toBe(true);
});

test("a theme.incoming.css link: state shows it, import replaces it, discard removes the link only", async () => {
  const m = await mac();
  await put(m, "theme.css", "OLD");
  await writeFile(join(m.root, "evil.css"), "EVIL");
  await symlink(join(m.root, "evil.css"), join(m.rice, "theme.incoming.css"));
  // The link is never accepted as a theme.
  const accept = await post(m, "/api/theme/incoming/accept", {});
  expect(accept.status).toBe(409);
  expect(((await accept.json()) as { code: string }).code).toBe("incoming_is_link");
  expect(await readFile(join(m.rice, "theme.css"), "utf8")).toBe("OLD");
  // Discard removes the link itself and keeps its target.
  const discard = await post(m, "/api/theme/incoming/discard", {});
  expect(discard.status).toBe(200);
  await expect(lstat(join(m.rice, "theme.incoming.css"))).rejects.toThrow();
  expect(await readFile(join(m.root, "evil.css"), "utf8")).toBe("EVIL");
  // An import replaces a link entry with a real file, and the target is kept.
  await symlink(join(m.root, "evil.css"), join(m.rice, "theme.incoming.css"));
  const res = await post(m, "/api/config/import", doc([{ path: "theme.css", content: "NEW" }]));
  expect(res.status).toBe(200);
  expect((await lstat(join(m.rice, "theme.incoming.css"))).isFile()).toBe(true);
  expect(await readFile(join(m.rice, "theme.incoming.css"), "utf8")).toBe("NEW");
  expect(await readFile(join(m.root, "evil.css"), "utf8")).toBe("EVIL");
});

test("accept answers 409 with a plain message when .replaced is a link, and changes nothing", async () => {
  const m = await mac();
  await put(m, "theme.css", "OLD");
  await put(m, "theme.incoming.css", "NEW");
  await mkdir(join(m.root, "out"));
  await symlink(join(m.root, "out"), join(m.rice, ".replaced"));
  const res = await post(m, "/api/theme/incoming/accept", {});
  expect(res.status).toBe(409);
  const body = (await res.json()) as { error: string; code: string };
  expect(body.code).toBe("replaced_unusable");
  expect(body.error).toContain(".replaced");
  expect(await readFile(join(m.rice, "theme.css"), "utf8")).toBe("OLD");
  expect(await readFile(join(m.rice, "theme.incoming.css"), "utf8")).toBe("NEW");
  expect(await readdir(join(m.root, "out"))).toEqual([]);
  // A file in place of .replaced is refused the same way.
  await rm(join(m.rice, ".replaced"));
  await writeFile(join(m.rice, ".replaced"), "x");
  expect((await post(m, "/api/theme/incoming/accept", {})).status).toBe(409);
});
