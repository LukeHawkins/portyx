import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import { ConfigStore, EventBus, ShortcutIcons, ShortcutMonitor } from "@daemon/services";
import type { PortyxConfig, ShortcutsResponse } from "@shared";
import type { Hono } from "hono";

let dir: string;
let cacheDir: string;
let store: ConfigStore;
let monitor: ShortcutMonitor;
let app: Hono;

/** A fetch stub: example.com serves HTML with a title + favicon link; the icon is a PNG. */
const fakeFetch = (async (input: string | URL | Request) => {
  const url = typeof input === "string" ? input : input.toString();
  if (url === "https://example.com") {
    return new Response(
      '<html><head><title>Example Site</title><link rel="icon" href="/fav.png"></head></html>',
      { headers: { "content-type": "text/html" } },
    );
  }
  if (url === "https://example.com/fav.png") {
    return new Response(new Uint8Array([1, 2, 3, 4]), { headers: { "content-type": "image/png" } });
  }
  return new Response("not found", { status: 404 });
}) as typeof fetch;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-sc-route-"));
  cacheDir = await mkdtemp(join(tmpdir(), "portyx-sc-cache-"));
  store = new ConfigStore(dir);
  const bus = new EventBus();
  const icons = new ShortcutIcons(cacheDir, fakeFetch);
  monitor = new ShortcutMonitor(store, bus, icons);
  app = createApp(store, bus, { shortcutIcons: icons, shortcutMonitor: monitor });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
  await rm(cacheDir, { recursive: true, force: true });
});

async function shortcuts(res: Response): Promise<ShortcutsResponse["shortcuts"]> {
  return ((await res.json()) as ShortcutsResponse).shortcuts;
}

async function addUrl(target = "https://example.com"): Promise<Response> {
  return app.request("/api/shortcuts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "url", target, category: "Development" }),
  });
}

test("GET /api/shortcuts starts empty", async () => {
  expect(await shortcuts(await app.request("/api/shortcuts"))).toEqual([]);
});

test("POST adds a shortcut (201), persists it, and resolves a derived name first", async () => {
  const res = await addUrl();
  expect(res.status).toBe(201);

  const [view] = await shortcuts(res);
  // The instant response uses the derived host name; the title arrives after warm.
  expect(view).toMatchObject({ kind: "url", target: "https://example.com", name: "example.com" });

  const config = (await (await app.request("/api/config")).json()) as PortyxConfig;
  expect(config.shortcuts).toHaveLength(1);
  expect(config.shortcuts[0]).toMatchObject({
    kind: "url",
    category: "Development",
    pinned: false,
  });
});

test("warming resolves the fetched title and a daemon-served favicon URL", async () => {
  await addUrl();
  await monitor.warm();

  const [view] = monitor.shortcuts;
  expect(view.name).toBe("Example Site");
  expect(view.iconUrl).toMatch(/^\/api\/shortcuts\/icons\/[0-9a-f]+$/);

  // The cached favicon is served back with its content-type.
  const icon = await app.request(view.iconUrl ?? "");
  expect(icon.status).toBe(200);
  expect(icon.headers.get("content-type")).toBe("image/png");
});

test("an app shortcut derives its name from the app and has no icon", async () => {
  const res = await app.request("/api/shortcuts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "app", target: "/Applications/Visual Studio Code.app" }),
  });
  const [view] = await shortcuts(res);
  expect(view).toMatchObject({ kind: "app", name: "Visual Studio Code" });
  expect(view.iconUrl).toBeUndefined();
});

test("PATCH overrides the name and survives a re-warm", async () => {
  const id = (await shortcuts(await addUrl()))[0].id;
  const res = await app.request(`/api/shortcuts/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "My Site", pinned: true }),
  });
  expect(res.status).toBe(200);

  await monitor.warm();
  const [view] = monitor.shortcuts;
  expect(view.name).toBe("My Site"); // override wins over the fetched title
  expect(view.pinned).toBe(true);
});

test("PATCH 404s for an unknown id", async () => {
  const res = await app.request("/api/shortcuts/nope", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "x" }),
  });
  expect(res.status).toBe(404);
  expect(((await res.json()) as { code: string }).code).toBe("not_found");
});

test("DELETE removes a shortcut", async () => {
  const id = (await shortcuts(await addUrl()))[0].id;
  const res = await app.request(`/api/shortcuts/${id}`, { method: "DELETE" });
  expect(res.status).toBe(200);
  expect(await shortcuts(res)).toEqual([]);
});

test("POST rejects an invalid body and a non-JSON body with the standard error shape", async () => {
  const invalid = await app.request("/api/shortcuts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "url" }), // missing target
  });
  expect(invalid.status).toBe(400);
  expect(((await invalid.json()) as { code: string }).code).toBe("validation_failed");

  const bad = await app.request("/api/shortcuts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{ not json",
  });
  expect(bad.status).toBe(400);
  expect(((await bad.json()) as { code: string }).code).toBe("bad_request");
});

test("POST /:id/launch 404s when no shortcut has that id", async () => {
  const res = await app.request("/api/shortcuts/nope/launch", { method: "POST" });
  expect(res.status).toBe(404);
});

test("GET /icons/:hash 404s for an unknown hash", async () => {
  expect((await app.request("/api/shortcuts/icons/deadbeef")).status).toBe(404);
});
