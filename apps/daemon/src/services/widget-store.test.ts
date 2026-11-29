import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { EventEmitter } from "node:events";
import type { FSWatcher } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WIDGETS_MAX, type WidgetsResponse } from "@shared";
import type { CompileCacheEntry } from "./widget-compiler";
import { frameVersion, TEMPLATE_PROBE } from "./widget-frame";
import {
  scanWidgets,
  WIDGET_DEBOUNCE_MS,
  WIDGET_MAX_WAIT_MS,
  WidgetStore,
  widgetsOff,
} from "./widget-store";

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

test("a widget is listed with its manifest, a versioned frame URL and no error", async () => {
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
  expect(info?.frameUrl).toMatch(/^\/widgets\/crypto\/frame\?v=[0-9a-f]{16}$/);
  const found = await store.frame("crypto");
  expect(found?.js).toContain("__portyxWidget");
  expect(info?.frameUrl).toBe(
    `/widgets/crypto/frame?v=${frameVersion(found?.hash as string, "T", "")}`,
  );
});

test("frame() gives the compiled script and the title, and nothing for an unknown, a switched off or a failed widget", async () => {
  await widget("crypto", "hi", '{"title":"Coins"}');
  await widget("off");
  await widget("broken", "x", "{nope");
  store = new WidgetStore({ dir: rice, disabled: () => ["off"] });
  const found = await store.frame("crypto");
  expect(found?.title).toBe("Coins");
  expect(found?.js).toContain("window.__portyxWidget=");
  expect(await store.frame("off")).toBeUndefined();
  expect(await store.frame("broken")).toBeUndefined();
  expect(await store.frame("nope")).toBeUndefined();
});

test("a missing runtime shows as an error on every widget that compiled, and clears when it returns", async () => {
  await widget("crypto");
  await widget("broken", "x", "{nope");
  let error: string | null = "the widget runtime is missing";
  store = new WidgetStore({
    dir: rice,
    runtime: async () => (error ? { error } : { runtime: { js: "", version: "0000000000000000" } }),
  });
  const byId = (r: Awaited<ReturnType<WidgetStore["response"]>>) =>
    new Map(r.widgets.map((w) => [w.id, w]));
  const missing = byId(await store.response());
  expect(missing.get("crypto")?.error).toBe("the widget runtime is missing");
  expect(missing.get("broken")?.error).toContain("widget.json");
  error = null;
  expect(byId(await store.response()).get("crypto")?.error).toBeNull();
});

test("only valid ids load: a bad folder name is listed with an error, files and hidden folders are skipped", async () => {
  await widget("zeta");
  await widget("alpha");
  await widget("Upper");
  await widget("1abc");
  await widget("has_underscore");
  await widget(".hidden");
  await writeFile(join(rice, "widgets", "readme.md"), "x");
  await writeFile(join(rice, "widgets", "portyx.d.ts"), "x");
  const widgets = await scanWidgets(rice);
  expect(widgets.map((w) => w.id)).toEqual(["1abc", "Upper", "alpha", "has_underscore", "zeta"]);
  for (const w of widgets) {
    if (["alpha", "zeta"].includes(w.id)) {
      expect(w.error).toBeNull();
    } else {
      expect(w.error).toContain("not loaded, a widget folder name must be lowercase");
      expect(w.js).toBeNull();
      expect(w.manifest).toBeNull();
    }
  }
});

test("a bad folder name is in the response with an error and no module URL", async () => {
  await widget("Bad-Name");
  await widget("good");
  store = new WidgetStore({ dir: rice });
  const { widgets } = await store.response();
  const bad = widgets.find((w) => w.id === "Bad-Name");
  expect(bad?.error).toContain("not loaded");
  expect(bad?.frameUrl).toBeNull();
  expect(bad?.manifest).toBeNull();
  expect(widgets.find((w) => w.id === "good")?.error).toBeNull();
  expect(await store.frame("Bad-Name")).toBeUndefined();
});

test("two widgets that replace one tile: the first wins, the second gets an error and still lists", async () => {
  await widget("aaa", "one", '{"title":"A","replaces":"weather"}');
  await widget("bbb", "two", '{"title":"B","replaces":"weather"}');
  await widget("ccc", "three", '{"title":"C","replaces":"todo"}');
  let disabled: string[] = [];
  store = new WidgetStore({ dir: rice, disabled: () => disabled });
  const byId = (r: WidgetsResponse) => new Map(r.widgets.map((w) => [w.id, w]));
  let list = byId(await store.response());
  expect(list.get("aaa")?.error).toBeNull();
  expect(list.get("bbb")?.error).toBe("weather is already replaced by aaa");
  expect(list.get("bbb")?.frameUrl).not.toBeNull();
  expect(list.get("ccc")?.error).toBeNull();
  // When the first is switched off, the second takes the place, as the dashboard does.
  disabled = ["aaa"];
  await store.refreshEnabled();
  list = byId(await store.response());
  expect(list.get("bbb")?.error).toBeNull();
  expect(list.get("aaa")?.error).toBeNull();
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
  expect(byId.get("badjson")?.error).toContain("widget.json is not valid JSON (JSON Parse error");
  expect(byId.get("badjson")?.frameUrl).toBeNull();
  expect(byId.get("badkey")?.error).toContain('unknown key "oops"');
  expect(byId.get("badimport")?.error).toContain("widgets can import only react and portyx");
  expect(byId.get("badimport")?.manifest).toEqual({ title: "T" });
  expect(await store.frame("badimport")).toBeUndefined();
  expect(await store.frame("missing")).toBeUndefined();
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
  expect(widgets[1]?.frameUrl).not.toBeNull();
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
  const first = seen.at(-1)?.widgets[0]?.frameUrl;
  expect(first).toMatch(/^\/widgets\/live\/frame\?v=/);

  const before = seen.length;
  await writeFile(join(rice, "widgets", "live", "tile.tsx"), TILE("two"));
  await waitFor(() => seen.length > before);
  expect(seen.at(-1)?.widgets[0]?.frameUrl).not.toBe(first);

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
  const cache = new Map<string, CompileCacheEntry>();
  const widgets = await scanWidgets(rice, cache);
  expect(widgets[0]?.hash).toBe(widgets[1]?.hash as string);
  expect(cache.size).toBe(1);
});

/** A fake `fs.watch`: it records each watcher, and a test fires its events by hand. */
function fakeWatch() {
  const made: {
    path: string;
    recursive: boolean;
    closed: boolean;
    fire: (filename: string | null) => void;
    fail: () => void;
  }[] = [];
  let recursiveThrows = false;
  const fn = ((path: string, options: { recursive?: boolean }, listener: unknown) => {
    const recursive = options.recursive === true;
    if (recursive && recursiveThrows) throw new Error("recursive watch is not supported");
    const emitter = new EventEmitter() as EventEmitter & { close: () => void };
    const entry = {
      path,
      recursive,
      closed: false,
      fire: (filename: string | null) =>
        (listener as (event: string, filename: string | null) => void)("change", filename),
      fail: () => emitter.emit("error", new Error("boom")),
    };
    emitter.close = () => {
      entry.closed = true;
    };
    made.push(entry);
    return emitter as unknown as FSWatcher;
  }) as unknown as typeof import("node:fs").watch;
  return {
    fn,
    made,
    open: () => made.filter((w) => !w.closed),
    throwOnRecursive: () => {
      recursiveThrows = true;
    },
  };
}

test("the default quiet time is 300 ms with a 1 s longest wait", () => {
  expect(WIDGET_DEBOUNCE_MS).toBe(300);
  expect(WIDGET_MAX_WAIT_MS).toBe(1000);
});

test("a steady stream of file events still reloads: the longest wait caps the debounce", async () => {
  await widget("a");
  const watcher = fakeWatch();
  store = new WidgetStore({
    dir: rice,
    debounceMs: 120,
    maxWaitMs: 250,
    watchFn: watcher.fn,
  });
  store.start();
  await store.response();
  const reload = spyOn(store, "reload");
  const inner = watcher.open().find((w) => w.recursive);
  expect(inner).toBeDefined();
  // An event every 40 ms for 800 ms: the quiet time of 120 ms never passes.
  for (let i = 0; i < 20; i++) {
    inner?.fire("a/tile.tsx");
    await Bun.sleep(40);
  }
  expect(reload.mock.calls.length).toBeGreaterThanOrEqual(2);
  await Bun.sleep(200);
});

test("a burst of events makes one reload, and only the changed widget is compiled again", async () => {
  await widget("a", "one");
  await widget("b", "one");
  const watcher = fakeWatch();
  store = new WidgetStore({ dir: rice, debounceMs: 30, watchFn: watcher.fn });
  store.start();
  const before = new Map((await store.response()).widgets.map((w) => [w.id, w.frameUrl]));
  // The rice-folder watcher is a real fs.watch (it ignores watchFn). On a slow machine it can
  // report the widgets folder we just created, late, and that asks for a full rescan which
  // correctly reads "b" too. Stop it, so only the events fired below can reload.
  (store as unknown as { outer: { stop(): void } }).outer.stop();
  const seen: WidgetsResponse[] = [];
  store.onChange((r) => seen.push(r));
  const reload = spyOn(store, "reload");
  // Both files change on disk, but only the folder "a" is reported.
  await writeFile(join(rice, "widgets", "a", "tile.tsx"), TILE("two"));
  await writeFile(join(rice, "widgets", "b", "tile.tsx"), TILE("two"));
  const inner = watcher.open().find((w) => w.recursive);
  for (let i = 0; i < 5; i++) inner?.fire(i % 2 ? "a/tile.tsx" : "a/widget.json");
  await waitFor(() => seen.length > 0);
  expect(reload).toHaveBeenCalledTimes(1);
  const after = new Map(seen[0]?.widgets.map((w) => [w.id, w.frameUrl]));
  expect(after.get("a")).not.toBe(before.get("a"));
  expect(after.get("b")).toBe(before.get("b"));
  // A full reload reads both again.
  await store.reload();
  expect(
    new Map((await store.response()).widgets.map((w) => [w.id, w.frameUrl])).get("b"),
  ).not.toBe(before.get("b"));
});

test("a new widget folder is compiled when only its name is reported", async () => {
  await widget("a");
  const watcher = fakeWatch();
  store = new WidgetStore({ dir: rice, debounceMs: 20, watchFn: watcher.fn });
  store.start();
  await store.response();
  const seen: WidgetsResponse[] = [];
  store.onChange((r) => seen.push(r));
  await widget("fresh");
  watcher
    .open()
    .find((w) => w.recursive)
    ?.fire("fresh");
  await waitFor(() =>
    seen.some((r) => r.widgets.some((w) => w.id === "fresh" && w.error === null)),
  );
});

test("when the recursive watcher cannot start, one watcher per widget folder takes over", async () => {
  await widget("a");
  await widget("b");
  const watcher = fakeWatch();
  watcher.throwOnRecursive();
  const errors = spyOn(console, "error").mockImplementation(() => {});
  store = new WidgetStore({ dir: rice, debounceMs: 20, watchFn: watcher.fn, watchRetryMs: 60_000 });
  store.start();
  await store.response();
  const open = watcher.open();
  expect(open.every((w) => !w.recursive)).toBe(true);
  expect(open.map((w) => w.path).sort()).toEqual(
    [join(rice, "widgets"), join(rice, "widgets", "a"), join(rice, "widgets", "b")].sort(),
  );
  const seen: WidgetsResponse[] = [];
  store.onChange((r) => seen.push(r));
  await writeFile(join(rice, "widgets", "b", "tile.tsx"), TILE("changed"));
  open.find((w) => w.path === join(rice, "widgets", "b"))?.fire("tile.tsx");
  await waitFor(() => seen.length > 0);
  errors.mockRestore();
});

test("when the recursive watcher fails later, live reload comes back by itself", async () => {
  await widget("a");
  const watcher = fakeWatch();
  const errors = spyOn(console, "error").mockImplementation(() => {});
  store = new WidgetStore({ dir: rice, debounceMs: 10, watchFn: watcher.fn, watchRetryMs: 30 });
  store.start();
  await store.response();
  const first = watcher.open().find((w) => w.recursive);
  first?.fail();
  expect(first?.closed).toBe(true);
  await waitFor(() => watcher.made.filter((w) => w.recursive).length >= 2);
  expect(watcher.open().filter((w) => w.recursive)).toHaveLength(1);
  errors.mockRestore();
});

test("a reload reads a small file into a small buffer, not into 256 KiB of zeros", async () => {
  await widget("a");
  await widget("b");
  const zeroed = spyOn(Buffer, "alloc");
  const unsafe = spyOn(Buffer, "allocUnsafe");
  const widgets = await scanWidgets(rice);
  expect(widgets.every((w) => w.error === null)).toBe(true);
  expect(zeroed.mock.calls.filter(([size]) => (size as number) > 10_000)).toEqual([]);
  expect(unsafe.mock.calls.length).toBeGreaterThanOrEqual(4);
  expect(unsafe.mock.calls.every(([size]) => (size as number) < 10_000)).toBe(true);
  zeroed.mockRestore();
  unsafe.mockRestore();
});

test("widgetsOff accepts off, 0 and false in any case, and nothing else", () => {
  for (const value of ["off", "OFF", "Off", "0", "false", "FALSE", " off "]) {
    expect(widgetsOff({ PORTYX_WIDGETS: value })).toBe(true);
  }
  for (const value of [undefined, "", "on", "1", "true", "no"]) {
    expect(widgetsOff({ PORTYX_WIDGETS: value })).toBe(false);
  }
});

test("with widgets off, the store lists nothing, serves no frame, and starts no watcher", async () => {
  await widget("crypto");
  const watchFn = (() => {
    throw new Error("a watcher must not start");
  }) as unknown as typeof import("node:fs").watch;
  store = new WidgetStore({ dir: rice, off: true, watchFn });
  const outerStart = spyOn((store as unknown as { outer: { start(): void } }).outer, "start");
  store.start();
  expect(outerStart).not.toHaveBeenCalled();
  await store.reload();
  expect(await store.response()).toEqual({
    dir: join(rice, "widgets"),
    widgets: [],
    disabledBy: "PORTYX_WIDGETS",
  });
  expect(await store.frame("crypto")).toBeUndefined();
  expect(store.get("crypto")).toBeUndefined();
});

test("the store reads PORTYX_WIDGETS when `off` is not given", async () => {
  await widget("crypto");
  const before = process.env.PORTYX_WIDGETS;
  process.env.PORTYX_WIDGETS = "OFF";
  try {
    store = new WidgetStore({ dir: rice });
  } finally {
    if (before === undefined) delete process.env.PORTYX_WIDGETS;
    else process.env.PORTYX_WIDGETS = before;
  }
  expect((await store.response()).disabledBy).toBe("PORTYX_WIDGETS");
  expect((await store.response()).widgets).toEqual([]);
});

test("the frame version covers the script escaping and the title escaping", () => {
  // The probe that makes the template hash holds a closing script tag and every escaped title
  // character, so a change to inlineScript or escapeHtml changes `v`.
  expect(TEMPLATE_PROBE.html).toContain("<\\/script<\\!--");
  expect(TEMPLATE_PROBE.html).toContain("<title>&lt;&gt;&amp;&quot;&#39;</title>");
  expect(TEMPLATE_PROBE.csp).toContain("sha256-");
});
