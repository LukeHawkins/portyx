import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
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
  if (url === "https://example.com/override.png") {
    return new Response(new Uint8Array([5, 6]), { headers: { "content-type": "image/png" } });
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

async function cachedIcon(): Promise<string> {
  await addUrl();
  await monitor.warm();
  return monitor.shortcuts[0].iconUrl ?? "";
}

test("served favicons carry nosniff, a sandbox CSP and an allow-listed content-type", async () => {
  const res = await app.request(await cachedIcon());
  expect(res.status).toBe(200);
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
  expect(res.headers.get("content-type")).toBe("image/png");
});

test("a cached SVG is served as 404", async () => {
  const hash = "b".repeat(40);
  await writeFile(join(cacheDir, `${hash}.svg`), "<svg onload=alert(1)/>");
  await writeFile(
    join(cacheDir, "index.json"),
    JSON.stringify({ [hash]: { icon: { ext: "svg", contentType: "image/svg+xml" } } }),
  );
  const fresh = new ShortcutIcons(cacheDir, fakeFetch);
  const a = createApp(store, new EventBus(), {
    shortcutIcons: fresh,
    shortcutMonitor: new ShortcutMonitor(store, new EventBus(), fresh),
  });
  expect((await a.request(`/api/shortcuts/icons/${hash}`)).status).toBe(404);
});

async function patch(id: string, body: unknown): Promise<Response> {
  return app.request(`/api/shortcuts/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("PATCH refuses script targets, bad icons and non-http iconUrls (400) and changes nothing", async () => {
  const id = (await shortcuts(await addUrl()))[0].id;
  for (const body of [
    { target: "javascript:alert(1)" },
    { target: "data:text/html,x" },
    { kind: "url", target: "javascript:alert(1)" },
    { icon: "javascript:alert(1)" },
    { iconUrl: "javascript:alert(1)" },
    { iconUrl: "file:///etc/passwd" },
  ]) {
    expect((await patch(id, body)).status).toBe(400);
  }
  expect((await store.findShortcut(id))?.target).toBe("https://example.com");
  expect((await patch(id, { target: "https://other.test", icon: "lucide:globe" })).status).toBe(
    200,
  );
});

test("POST refuses a non-http iconUrl and a malformed icon", async () => {
  for (const extra of [{ iconUrl: "data:image/png;base64,AA" }, { icon: "si:a b" }]) {
    const res = await app.request("/api/shortcuts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "url", target: "https://example.com", ...extra }),
    });
    expect(res.status).toBe(400);
  }
});

test("an iconUrl override is fetched by the daemon and served from the same-origin icon route", async () => {
  const res = await app.request("/api/shortcuts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      kind: "url",
      target: "https://example.com",
      iconUrl: "https://example.com/override.png",
    }),
  });
  expect(res.status).toBe(201);
  await monitor.warm();
  const view = monitor.shortcuts[0];
  expect(view.iconUrl).toMatch(/^\/api\/shortcuts\/icons\/[0-9a-f]+$/);
  expect(view.iconUrl).not.toContain("example.com");
});

test("deleting a shortcut prunes its cached icon file", async () => {
  const id = (await shortcuts(await addUrl()))[0].id;
  await monitor.warm();
  expect((await readdir(cacheDir)).some((f) => f.endsWith(".png"))).toBe(true);
  await app.request(`/api/shortcuts/${id}`, { method: "DELETE" });
  await monitor.warm();
  expect((await readdir(cacheDir)).some((f) => f.endsWith(".png"))).toBe(false);
});

test("PATCH re-checks the stored target when only the kind changes, and the stored kind when only the target does", async () => {
  const urlId = (await shortcuts(await addUrl()))[0].id;
  expect((await patch(urlId, { target: "ftp://x.test/" })).status).toBe(400);
  const appRes = await app.request("/api/shortcuts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "app", target: "Safari" }),
  });
  const appId = (await shortcuts(appRes)).find((s) => s.kind === "app")?.id ?? "";
  expect((await patch(appId, { kind: "url" })).status).toBe(400);
});

test("an app shortcut's iconUrl override is never exposed as a remote URL", async () => {
  await app.request("/api/shortcuts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      kind: "app",
      target: "Safari",
      iconUrl: "https://example.com/override.png",
    }),
  });
  expect(monitor.shortcuts[0].iconUrl).toBeUndefined(); // before the daemon cached it
  await monitor.warm();
  expect(monitor.shortcuts[0].iconUrl).toMatch(/^\/api\/shortcuts\/icons\/[0-9a-f]+$/);
});
