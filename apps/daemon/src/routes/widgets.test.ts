import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import { ConfigStore, EventBus, WidgetStore } from "@daemon/services";
import type { DaemonEvent, WidgetsResponse } from "@shared";
import type { Hono } from "hono";

let root: string;
let rice: string;
let config: ConfigStore;
let widgets: WidgetStore;
let bus: EventBus;
let app: Hono;
const events: DaemonEvent[] = [];

const TILE = `import { useState } from "react";
export default function Tile() { const [n] = useState(1); return <div>{n}</div>; }
`;

async function widget(id: string, tile = TILE, manifest = '{"title":"T"}') {
  const dir = join(rice, "widgets", id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "tile.tsx"), tile);
  await writeFile(join(dir, "widget.json"), manifest);
}

function build(options: { webDist?: string } = {}): Hono {
  return createApp(config, bus, { widgets, ...options });
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "portyx-widget-routes-"));
  rice = join(root, "rice");
  events.length = 0;
  bus = new EventBus();
  bus.subscribe((event) => events.push(event));
  config = new ConfigStore(join(root, "config"));
  widgets = new WidgetStore({
    dir: rice,
    disabled: async () => (await config.read()).settings.disabledWidgets ?? [],
  });
  widgets.onChange((data) => bus.publish({ type: "widgets", data }));
  app = build();
});

afterEach(async () => {
  widgets.stop();
  await rm(root, { recursive: true, force: true });
});

async function list(): Promise<WidgetsResponse> {
  return (await (await app.request("/api/widgets")).json()) as WidgetsResponse;
}

test("GET /api/widgets lists the widgets, and an empty list when there are none", async () => {
  expect(await list()).toEqual({ dir: join(rice, "widgets"), widgets: [] });
  await widget("crypto");
  await widget("bad", TILE, "{nope");
  widgets = new WidgetStore({ dir: rice });
  app = build();
  const body = await list();
  expect(body.widgets.map((w) => w.id)).toEqual(["bad", "crypto"]);
  expect(body.widgets[1]?.moduleUrl).toMatch(/^\/widgets\/crypto\.js\?v=[0-9a-f]{16}$/);
  expect(body.widgets[0]).toMatchObject({ manifest: null, moduleUrl: null, enabled: true });
  expect(body.widgets[0]?.error).toBe(
    "widget.json is not valid JSON (JSON Parse error: Expected '}')",
  );
});

test("GET /widgets/<id>.js serves the compiled module as JavaScript, immutable for its own version", async () => {
  await widget("crypto");
  const { widgets: found } = await list();
  const url = found[0]?.moduleUrl as string;
  const res = await app.request(url);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
  expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.headers.get("cross-origin-resource-policy")).toBe("same-origin");
  const js = await res.text();
  expect(js).toContain("window.__portyxKit");
  expect(js).not.toMatch(/\bimport\s*[\w{*'"]/);
});

test("a missing or stale version gets the current module with no-cache", async () => {
  await widget("crypto");
  const url = ((await list()).widgets[0]?.moduleUrl as string).split("?")[0] as string;
  const current = await (
    await app.request(`${url}?v=${(await list()).widgets[0]?.moduleUrl?.split("=")[1]}`)
  ).text();
  for (const path of [url, `${url}?v=stale`]) {
    const res = await app.request(path);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(await res.text()).toBe(current);
  }
});

test("an unknown id, a bad id, a wrong extension and a widget that did not compile are 404", async () => {
  await widget("good");
  await widget("broken", "export const x = 1;");
  for (const path of [
    "/widgets/nope.js",
    "/widgets/broken.js",
    "/widgets/good.txt",
    "/widgets/good",
    "/widgets/Good.js",
    "/widgets/..%2Fconfig.js",
    "/widgets/a/b.js",
    "/widgets/",
  ]) {
    const res = await app.request(path);
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "widget module not found", code: "not_found" });
  }
});

test("/widgets is answered before the SPA catch-all, which still serves everything else", async () => {
  const dist = join(root, "dist");
  await mkdir(dist);
  await writeFile(join(dist, "index.html"), "<!doctype html><title>spa</title>");
  await widget("crypto");
  app = build({ webDist: dist });
  const url = (await list()).widgets[0]?.moduleUrl as string;
  const mod = await app.request(url);
  expect(mod.headers.get("content-type")).toContain("text/javascript");
  const miss = await app.request("/widgets/nope.js");
  expect(miss.status).toBe(404);
  expect(await miss.text()).not.toContain("<title>spa</title>");
  const home = await app.request("/");
  expect(await home.text()).toContain("<title>spa</title>");
});

test("the request guard: a same-origin module GET passes, a cross-site or foreign-host one does not", async () => {
  await widget("crypto");
  const url = (await list()).widgets[0]?.moduleUrl as string;
  const ok = await app.request(url, { headers: { "sec-fetch-site": "same-origin" } });
  expect(ok.status).toBe(200);
  expect((await app.request(url, { headers: { "sec-fetch-site": "none" } })).status).toBe(200);
  const cross = await app.request(url, { headers: { "sec-fetch-site": "cross-site" } });
  expect(cross.status).toBe(403);
  expect(((await cross.json()) as { code: string }).code).toBe("cross_site");
  const rebind = await app.request(url, { headers: { host: "evil.example:5050" } });
  expect(rebind.status).toBe(403);
  expect(((await rebind.json()) as { code: string }).code).toBe("bad_host");
  // The dashboard page itself is still reachable cross-site (a plain link).
  expect((await app.request("/", { headers: { "sec-fetch-site": "cross-site" } })).status).not.toBe(
    403,
  );
});

test("disabledWidgets is saved, flips enabled in the list and publishes a widgets event", async () => {
  await widget("a");
  await widget("b");
  await list();
  const patch = (body: unknown) =>
    app.request("/api/config", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const res = await patch({ disabledWidgets: ["b"] });
  expect(res.status).toBe(200);
  expect(
    ((await res.json()) as { settings: { disabledWidgets: string[] } }).settings.disabledWidgets,
  ).toEqual(["b"]);
  expect((await list()).widgets.map((w) => [w.id, w.enabled])).toEqual([
    ["a", true],
    ["b", false],
  ]);
  const pushed = events.filter((e) => e.type === "widgets");
  expect(pushed).toHaveLength(1);
  expect((pushed[0]?.data as WidgetsResponse).widgets.map((w) => w.enabled)).toEqual([true, false]);
  // The same list again changes nothing, so nothing is pushed.
  await patch({ disabledWidgets: ["b"] });
  expect(events.filter((e) => e.type === "widgets")).toHaveLength(1);
});
