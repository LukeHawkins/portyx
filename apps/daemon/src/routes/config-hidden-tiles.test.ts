import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import { ConfigStore, defaultConfig, EventBus, WidgetStore } from "@daemon/services";
import { CONFIG_EXPORT_FORMAT, CONFIG_EXPORT_VERSION, LOOKS, type PortyxConfig } from "@shared";
import type { Hono } from "hono";
import { ValidationError, validateSettingsPatch } from "./config-validation";

let root: string;
let dir: string;
let app: Hono;
let store: ConfigStore;
const widgets: WidgetStore[] = [];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "portyx-hidden-tiles-"));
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

function send(method: string, path: string, body: unknown): Promise<Response> {
  return Promise.resolve(
    app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function refused(value: unknown): string {
  try {
    validateSettingsPatch({ hiddenTiles: value });
  } catch (err) {
    expect(err).toBeInstanceOf(ValidationError);
    return (err as Error).message;
  }
  throw new Error("expected a ValidationError");
}

test("a fresh config has no hiddenTiles field", async () => {
  expect(defaultConfig().settings.hiddenTiles).toBeUndefined();
  expect((await store.read()).settings.hiddenTiles).toBeUndefined();
});

test("validation: accepts known unique ids, also an empty list", () => {
  expect(validateSettingsPatch({ hiddenTiles: ["todo", "weather"] }).hiddenTiles).toEqual([
    "todo",
    "weather",
  ]);
  expect(validateSettingsPatch({ hiddenTiles: [] }).hiddenTiles).toEqual([]);
});

test("validation: refuses unknown ids, repeats, non-lists and non-strings", () => {
  expect(refused(["clock"])).toContain("known tile ids");
  expect(refused(["todo", "todo"])).toContain("repeat");
  expect(refused("todo")).toContain("list");
  expect(refused(null)).toContain("list");
  expect(refused([1])).toContain("known tile ids");
  expect(
    refused(["todo", "localhost", "quick-launch", "weather", "now-playing", "shortcuts", "todo"]),
  ).toContain("list");
});

test("PATCH stores each look and the config keeps it", async () => {
  for (const id of ["calm", "balanced", "full"] as const) {
    const res = await send("PATCH", "/api/config", { hiddenTiles: [...LOOKS[id]] });
    expect(res.status).toBe(200);
    expect(((await res.json()) as PortyxConfig).settings.hiddenTiles).toEqual([...LOOKS[id]]);
    expect((await new ConfigStore(dir).read()).settings.hiddenTiles).toEqual([...LOOKS[id]]);
  }
});

test("PATCH of another field keeps hiddenTiles", async () => {
  await send("PATCH", "/api/config", { hiddenTiles: ["todo"] });
  await send("PATCH", "/api/config", { displayName: "Luke" });
  expect((await store.read()).settings.hiddenTiles).toEqual(["todo"]);
});

test("PATCH with an unknown id is a 400 in the repo error shape", async () => {
  const res = await send("PATCH", "/api/config", { hiddenTiles: ["nope"] });
  expect(res.status).toBe(400);
  const body = (await res.json()) as { error: string; code: string };
  expect(typeof body.error).toBe("string");
  expect(typeof body.code).toBe("string");
});

test("an old config without the field stays without it, also after another PATCH", async () => {
  const old = defaultConfig();
  await writeFile(join(dir, "config.json"), JSON.stringify(old), { flag: "w" }).catch(async () => {
    await store.read();
    await writeFile(join(dir, "config.json"), JSON.stringify(old));
  });
  const fresh = new ConfigStore(dir);
  expect((await fresh.read()).settings.hiddenTiles).toBeUndefined();
  await fresh.patchSettings({ displayName: "x" });
  const onDisk = JSON.parse(await readFile(join(dir, "config.json"), "utf8")) as PortyxConfig;
  expect("hiddenTiles" in onDisk.settings).toBe(false);
});

test("export, import and restore carry hiddenTiles", async () => {
  await send("PATCH", "/api/config", { hiddenTiles: ["todo", "weather"] });
  const exported = (await (await app.request("/api/config/export")).json()) as {
    config: PortyxConfig;
  };
  expect(exported.config.settings.hiddenTiles).toEqual(["todo", "weather"]);

  await send("PATCH", "/api/config", { hiddenTiles: [] });
  const doc = {
    format: CONFIG_EXPORT_FORMAT,
    version: CONFIG_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    config: exported.config,
  };
  const res = await send("POST", "/api/config/import", doc);
  expect(res.status).toBe(200);
  expect(((await res.json()) as PortyxConfig).settings.hiddenTiles).toEqual(["todo", "weather"]);
});

test("import: a file from a newer version drops the unknown tile ids and keeps the known ones", async () => {
  const cfg = (await (await app.request("/api/config")).json()) as PortyxConfig;
  (cfg.settings as { hiddenTiles?: string[] }).hiddenTiles = ["todo", "future-tile", "todo"];
  const doc = {
    format: CONFIG_EXPORT_FORMAT,
    version: CONFIG_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    config: cfg,
  };
  const res = await send("POST", "/api/config/import", doc);
  expect(res.status).toBe(200);
  expect(((await res.json()) as PortyxConfig).settings.hiddenTiles).toEqual(["todo"]);
});

test("import: an old file without the field leaves it absent", async () => {
  const cfg = (await (await app.request("/api/config")).json()) as PortyxConfig;
  const doc = {
    format: CONFIG_EXPORT_FORMAT,
    version: CONFIG_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    config: cfg,
  };
  const res = await send("POST", "/api/config/import", doc);
  expect(res.status).toBe(200);
  expect("hiddenTiles" in ((await res.json()) as PortyxConfig).settings).toBe(false);
});
