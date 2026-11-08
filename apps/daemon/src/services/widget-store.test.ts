import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WIDGETS_MAX, type WidgetsResponse } from "@shared";
import { scanWidgets, WidgetStore } from "./widget-store";

let root: string;
let rice: string;
let store: WidgetStore | null = null;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "portyx-widget-store-"));
  rice = join(root, "rice");
});

afterEach(async () => {
  store?.stop();
  store = null;
  await rm(root, { recursive: true, force: true });
});

const TILE = (text: string) => `export default function Tile() { return <div>${text}</div>; }\n`;

async function widget(id: string, text = "hi", manifest = '{"title":"T"}') {
  const dir = join(rice, "widgets", id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "tile.tsx"), TILE(text));
  await writeFile(join(dir, "widget.json"), manifest);
}

async function waitFor(check: () => boolean, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(10);
  }
}

test("no rice folder and no widgets folder both mean no widgets, and nothing is created", async () => {
  store = new WidgetStore({ dir: rice });
  expect(await store.response()).toEqual({ dir: join(rice, "widgets"), widgets: [] });
  expect(await Bun.file(rice).exists()).toBe(false);
  await mkdir(rice);
  expect((await new WidgetStore({ dir: rice }).response()).widgets).toEqual([]);
});

test("a widget is listed with its manifest, a versioned module URL and no error", async () => {
  await widget("crypto");
  store = new WidgetStore({ dir: rice });
  const { widgets, dir } = await store.response();
  expect(dir).toBe(join(rice, "widgets"));
  expect(widgets).toHaveLength(1);
  const [info] = widgets;
  expect(info?.id).toBe("crypto");
  expect(info?.manifest).toEqual({ title: "T" });
  expect(info?.enabled).toBe(true);
  expect(info?.error).toBeNull();
  expect(info?.moduleUrl).toMatch(/^\/widgets\/crypto\.js\?v=[0-9a-f]{16}$/);
  const found = await store.module("crypto");
  expect(found?.js).toContain("export");
  expect(info?.moduleUrl).toContain(found?.hash as string);
});

test("only valid ids load: odd names, files and hidden folders are skipped; ids sort", async () => {
  await widget("zeta");
  await widget("alpha");
  await widget("Upper");
  await widget("1abc");
  await widget("has_underscore");
  await widget(".hidden");
  await writeFile(join(rice, "widgets", "readme.md"), "x");
  await writeFile(join(rice, "widgets", "portyx.d.ts"), "x");
  const widgets = await scanWidgets(rice);
  expect(widgets.map((w) => w.id)).toEqual(["alpha", "zeta"]);
});

test("a broken widget is listed with its error and a null module, the rest still load", async () => {
  await widget("good");
  await widget("badjson", "x", "{nope");
  await widget("badkey", "x", '{"title":"T","oops":1}');
  await widget("badimport");
  await writeFile(
    join(rice, "widgets", "badimport", "tile.tsx"),
    `import _ from "lodash";\nexport default () => <div>{_.x}</div>;`,
  );
  store = new WidgetStore({ dir: rice });
  const byId = new Map((await store.response()).widgets.map((w) => [w.id, w]));
  expect(byId.get("good")?.error).toBeNull();
  expect(byId.get("badjson")?.error).toBe("widget.json is not valid JSON");
  expect(byId.get("badjson")?.moduleUrl).toBeNull();
  expect(byId.get("badkey")?.error).toContain('unknown key "oops"');
  expect(byId.get("badimport")?.error).toContain("widgets can import only react and portyx");
  expect(byId.get("badimport")?.manifest).toEqual({ title: "T" });
  expect(await store.module("badimport")).toBeUndefined();
  expect(await store.module("missing")).toBeUndefined();
});

test("at most WIDGETS_MAX widgets load, the extra folders are listed with an error", async () => {
  for (let i = 0; i < WIDGETS_MAX + 2; i++) await widget(`w${String(i).padStart(2, "0")}`);
  const widgets = await scanWidgets(rice);
  expect(widgets).toHaveLength(WIDGETS_MAX + 2);
  expect(widgets.slice(0, WIDGETS_MAX).every((w) => w.error === null)).toBe(true);
  const extra = widgets.slice(WIDGETS_MAX);
  expect(extra.map((w) => w.id)).toEqual(["w24", "w25"]);
  for (const w of extra) {
    expect(w.error).toBe(`more than ${WIDGETS_MAX} widgets: this one is not loaded`);
    expect(w.js).toBeNull();
  }
});

test("a widgets folder that is a link to another folder is not read", async () => {
  const other = join(root, "other");
  await mkdir(join(other, "evil"), { recursive: true });
  await writeFile(join(other, "evil", "tile.tsx"), TILE("evil"));
  await writeFile(join(other, "evil", "widget.json"), '{"title":"Evil"}');
  await mkdir(rice, { recursive: true });
  await symlink(other, join(rice, "widgets"));
  expect(await scanWidgets(rice)).toEqual([]);
});

test("a widget folder that is a link outside the rice folder lists an error and reads nothing", async () => {
  const other = join(root, "other");
  await mkdir(other, { recursive: true });
  await writeFile(join(other, "tile.tsx"), TILE("evil"));
  await writeFile(join(other, "widget.json"), '{"title":"Evil"}');
  await mkdir(join(rice, "widgets"), { recursive: true });
  await symlink(other, join(rice, "widgets", "evil"));
  await widget("fine");
  const widgets = await scanWidgets(rice);
  expect(widgets.map((w) => w.id)).toEqual(["evil", "fine"]);
  expect(widgets[0]?.js).toBeNull();
  expect(widgets[0]?.error).toContain("leads outside the rice folder");
  expect(widgets[1]?.error).toBeNull();
});

test("a rice folder that is itself a link works: files stay inside its real path", async () => {
  await widget("ok");
  const link = join(root, "rice-link");
  await symlink(rice, link);
  const widgets = await scanWidgets(link);
  expect(widgets.map((w) => [w.id, w.error])).toEqual([["ok", null]]);
});

test("enabled follows the disabled list, and get() reports it", async () => {
  await widget("a");
  await widget("b");
  let disabled: string[] = ["b"];
  store = new WidgetStore({ dir: rice, disabled: () => disabled });
  const { widgets } = await store.response();
  expect(widgets.map((w) => [w.id, w.enabled])).toEqual([
    ["a", true],
    ["b", false],
  ]);
  // A disabled widget still compiles, so turning it on is instant.
  expect(widgets[1]?.moduleUrl).not.toBeNull();
  expect(store.get("a")).toEqual({ manifest: { title: "T" }, enabled: true });
  expect(store.get("b")?.enabled).toBe(false);
  expect(store.get("nope")).toBeUndefined();

  const seen: WidgetsResponse[] = [];
  store.onChange((r) => seen.push(r));
  disabled = [];
  await store.refreshEnabled();
  expect(seen).toHaveLength(1);
  expect(seen[0]?.widgets.map((w) => w.enabled)).toEqual([true, true]);
  expect(store.get("b")?.enabled).toBe(true);
  // Nothing changed: no event.
  await store.refreshEnabled();
  expect(seen).toHaveLength(1);
});

test("get() of a broken widget has a null manifest", async () => {
  await widget("broken", "x", "{nope");
  store = new WidgetStore({ dir: rice });
  await store.response();
  expect(store.get("broken")).toEqual({ manifest: null, enabled: true });
});

test("the watcher publishes when a widget is added, edited and removed", async () => {
  await mkdir(join(rice, "widgets"), { recursive: true });
  store = new WidgetStore({ dir: rice, debounceMs: 20 });
  const seen: WidgetsResponse[] = [];
  store.onChange((r) => seen.push(r));
  store.start();
  await store.response();
  await Bun.sleep(100);

  await widget("live", "one");
  await waitFor(() => seen.some((r) => r.widgets.some((w) => w.id === "live")));
  const first = seen.at(-1)?.widgets[0]?.moduleUrl;
  expect(first).toMatch(/^\/widgets\/live\.js\?v=/);

  const before = seen.length;
  await writeFile(join(rice, "widgets", "live", "tile.tsx"), TILE("two"));
  await waitFor(() => seen.length > before);
  expect(seen.at(-1)?.widgets[0]?.moduleUrl).not.toBe(first);

  await rm(join(rice, "widgets", "live"), { recursive: true });
  await waitFor(() => seen.at(-1)?.widgets.length === 0);
});

test("the watcher notices a widgets folder that is created after the start", async () => {
  await mkdir(rice, { recursive: true });
  store = new WidgetStore({ dir: rice, debounceMs: 20 });
  const seen: WidgetsResponse[] = [];
  store.onChange((r) => seen.push(r));
  store.start();
  await store.response();
  await Bun.sleep(100);
  await widget("late");
  await waitFor(() => seen.some((r) => r.widgets.some((w) => w.id === "late" && w.error === null)));
});

test("identical sources reuse the compiled module: the cache holds only current hashes", async () => {
  await widget("a", "same");
  await widget("b", "same");
  const cache = new Map<string, string>();
  const widgets = await scanWidgets(rice, cache);
  expect(widgets[0]?.hash).toBe(widgets[1]?.hash as string);
  expect(cache.size).toBe(1);
});
