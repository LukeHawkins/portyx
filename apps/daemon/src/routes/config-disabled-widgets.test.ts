import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import { ConfigStore, defaultConfig, EventBus, WidgetStore } from "@daemon/services";
import { DISABLED_WIDGETS_MAX } from "@daemon/services/config-store";
import { WIDGETS_MAX } from "@shared";
import type { Hono } from "hono";
import { ValidationError, validateSettingsPatch } from "./config-validation";

let root: string;
let dir: string;
let app: Hono;
let store: ConfigStore;
const widgets: WidgetStore[] = [];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "portyx-disabled-widgets-"));
  dir = join(root, "config");
  store = new ConfigStore(dir);
  app = makeApp(store);
});

afterEach(async () => {
  for (const w of widgets.splice(0)) w.stop();
  await rm(root, { recursive: true, force: true });
});

function makeApp(s: ConfigStore): Hono {
  const w = new WidgetStore({ dir: join(root, "rice") });
  widgets.push(w);
  return createApp(s, new EventBus(), { widgets: w });
}

function patch(body: unknown): Promise<Response> {
  return Promise.resolve(
    app.request("/api/config", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function refused(value: unknown): string {
  try {
    validateSettingsPatch({ disabledWidgets: value });
  } catch (err) {
    expect(err).toBeInstanceOf(ValidationError);
    return (err as Error).message;
  }
  throw new Error("expected a ValidationError");
}

test("a fresh config has an empty disabledWidgets list", async () => {
  expect(defaultConfig().settings.disabledWidgets).toEqual([]);
  expect((await store.read()).settings.disabledWidgets).toEqual([]);
});

test("a legacy config without the field reads as an empty list", async () => {
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({ services: [], shortcuts: [], settings: { theme: "light" } }),
  );
  const config = await new ConfigStore(dir).read();
  expect(config.settings.theme).toBe("light");
  expect(config.settings.disabledWidgets).toEqual([]);
});

test("a stored list may hold up to 4 x WIDGETS_MAX ids, and no more", async () => {
  await mkdir(dir, { recursive: true });
  const many = Array.from({ length: DISABLED_WIDGETS_MAX + 5 }, (_, i) => `w${i}`);
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({ services: [], shortcuts: [], settings: { disabledWidgets: many } }),
  );
  const read = (await new ConfigStore(dir).read()).settings.disabledWidgets ?? [];
  expect(read).toEqual(many.slice(0, DISABLED_WIDGETS_MAX));
});

test("a stored list keeps its valid, distinct ids and drops the rest", async () => {
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({
      services: [],
      shortcuts: [],
      settings: { disabledWidgets: ["a", "a", "B", 7, "x y", "b-2", null] },
    }),
  );
  expect((await new ConfigStore(dir).read()).settings.disabledWidgets).toEqual(["a", "b-2"]);
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({ services: [], shortcuts: [], settings: { disabledWidgets: "a" } }),
  );
  expect((await new ConfigStore(dir).read()).settings.disabledWidgets).toEqual([]);
});

test("validation: an array of distinct valid ids, at most 4 x WIDGETS_MAX", () => {
  expect(validateSettingsPatch({ disabledWidgets: [] }).disabledWidgets).toEqual([]);
  expect(validateSettingsPatch({ disabledWidgets: ["a", "b-1"] }).disabledWidgets).toEqual([
    "a",
    "b-1",
  ]);
  for (const bad of ["a", null, {}, [1], ["A"], ["1a"], ["a b"], ["a/b"], [""], ["a".repeat(41)]]) {
    expect(refused(bad)).toContain("disabledWidgets");
  }
  expect(refused(["a", "a"])).toBe("disabledWidgets must not repeat an id");
  // The cap is 4 x WIDGETS_MAX: more folders can be on disk than the scan loads.
  expect(DISABLED_WIDGETS_MAX).toBe(4 * WIDGETS_MAX);
  const many = Array.from({ length: DISABLED_WIDGETS_MAX + 1 }, (_, i) => `w${i}`);
  expect(refused(many)).toContain(`at most ${DISABLED_WIDGETS_MAX}`);
  expect(
    validateSettingsPatch({ disabledWidgets: many.slice(0, DISABLED_WIDGETS_MAX) }).disabledWidgets,
  ).toHaveLength(DISABLED_WIDGETS_MAX);
});

async function widgetOnDisk(id: string): Promise<void> {
  await mkdir(join(root, "rice", "widgets", id), { recursive: true });
  await writeFile(join(root, "rice", "widgets", id, "tile.tsx"), "export default () => null;\n");
}

test("PATCH /api/config saves the list and refuses a bad one with 400", async () => {
  await widgetOnDisk("clock-two");
  const ok = await patch({ disabledWidgets: ["clock-two"] });
  expect(ok.status).toBe(200);
  expect((await store.read()).settings.disabledWidgets).toEqual(["clock-two"]);
  // Another field's patch keeps the list.
  await patch({ displayName: "Luke" });
  expect((await store.read()).settings.disabledWidgets).toEqual(["clock-two"]);
  const bad = await patch({ disabledWidgets: ["Bad Id"] });
  expect(bad.status).toBe(400);
  expect(((await bad.json()) as { code: string }).code).toBeString();
  expect((await store.read()).settings.disabledWidgets).toEqual(["clock-two"]);
  await patch({ disabledWidgets: [] });
  expect((await store.read()).settings.disabledWidgets).toEqual([]);
});

test("PATCH drops an id that is not on disk, so a stale id never fills the cap", async () => {
  await widgetOnDisk("real");
  const stale = Array.from(
    { length: WIDGETS_MAX },
    (_, i) => `stale${String.fromCharCode(97 + i)}`,
  );
  // 24 stale ids and one real id is 25 ids: it must not hit the cap.
  const res = await patch({ disabledWidgets: [...stale, "real"] });
  expect(res.status).toBe(200);
  expect((await store.read()).settings.disabledWidgets).toEqual(["real"]);
  // A badly formed id is still refused.
  expect((await patch({ disabledWidgets: ["real", "Bad Id"] })).status).toBe(400);
  expect((await store.read()).settings.disabledWidgets).toEqual(["real"]);
});

test("PATCH keeps every id when the rice folder cannot be read (nothing is pruned)", async () => {
  await widgetOnDisk("one");
  await widgetOnDisk("two");
  await patch({ disabledWidgets: ["one"] });
  await rename(join(root, "rice"), join(root, "rice-away"));
  const res = await patch({ disabledWidgets: ["one", "two"] });
  await rename(join(root, "rice-away"), join(root, "rice"));
  expect(res.status).toBe(200);
  expect((await store.read()).settings.disabledWidgets).toEqual(["one", "two"]);
});

test("an export and import round trip keeps the list", async () => {
  await widgetOnDisk("a");
  await widgetOnDisk("b");
  await patch({ disabledWidgets: ["a", "b"] });
  const exported = await (await app.request("/api/config/export")).json();
  await patch({ disabledWidgets: [] });
  const res = await app.request("/api/config/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(exported),
  });
  expect(res.status).toBe(200);
  expect((await store.read()).settings.disabledWidgets).toEqual(["a", "b"]);
});
