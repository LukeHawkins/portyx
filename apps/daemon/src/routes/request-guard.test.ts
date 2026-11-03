import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import { ConfigStore, EventBus, HistoryStore } from "@daemon/services";
import type { Hono } from "hono";
import { DEV_WEB_ORIGIN } from "./request-guard";

const HOST = "127.0.0.1:37291";

let dir: string;
let store: ConfigStore;
let app: Hono;
let spawned: number;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-guard-"));
  store = new ConfigStore(dir);
  spawned = 0;
  app = createApp(store, new EventBus(), {
    history: new HistoryStore(dir),
    spawn: async () => {
      spawned += 1;
      return { code: 0, stdout: "/x\n", stderr: "" };
    },
  });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

interface Call {
  method?: string;
  host?: string;
  origin?: string;
  type?: string | null;
  body?: string;
}

/** A request through the real app. `type: null` sends no Content-Type. */
function call(path: string, c: Call = {}): Promise<Response> {
  const headers: Record<string, string> = { host: c.host ?? HOST };
  if (c.origin !== undefined) headers.origin = c.origin;
  if (c.type !== null) headers["content-type"] = c.type ?? "application/json";
  if (c.body !== undefined)
    headers["content-length"] = String(new TextEncoder().encode(c.body).length);
  return Promise.resolve(app.request(path, { method: c.method ?? "GET", headers, body: c.body }));
}

const patchTheme = (c: Call = {}) =>
  call("/api/config", { method: "PATCH", body: JSON.stringify({ theme: "light" }), ...c });
const record = (c: Call = {}) =>
  call("/api/history", {
    method: "POST",
    body: JSON.stringify({ kind: "search", value: "a" }),
    ...c,
  });
const history = async () =>
  ((await (await call("/api/history")).json()) as { entries: unknown[] }).entries;

async function expectCode(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  const body = (await res.json()) as { error: string; code: string };
  expect(body.code).toBe(code);
  expect(typeof body.error).toBe("string");
}

// Rule a: Host

test("loopback Hosts pass on every method, with or without a port", async () => {
  for (const host of ["localhost", "localhost:37291", "127.0.0.1", HOST, "[::1]", "[::1]:37291"]) {
    expect((await call("/api/health", { host })).status).toBe(200);
    expect((await patchTheme({ host })).status).toBe(200);
  }
});

test("a rebinding Host is refused on reads and writes (bad_host)", async () => {
  for (const host of [
    "evil.example:37291",
    "evil.example",
    "127.0.0.1.evil.example",
    "localhost.evil.example:37291",
    "localhost@evil.example",
    "localhost:37291/x",
    "10.0.0.5:37291",
  ]) {
    await expectCode(await call("/api/health", { host }), 403, "bad_host");
    await expectCode(await call("/api/config", { host }), 403, "bad_host");
    await expectCode(await patchTheme({ host }), 403, "bad_host");
  }
  expect((await store.read()).settings.theme).not.toBe("light");
});

test("a rebinding page with a matching Origin and Host is still refused", async () => {
  const host = "evil.example:37291";
  const res = await patchTheme({ host, origin: `http://${host}` });
  await expectCode(res, 403, "bad_host");
  expect((await store.read()).settings.theme).not.toBe("light");
  await expectCode(await call("/api/events", { host }), 403, "bad_host");
});

// Rule b: Origin on writes

test("a write with no Origin passes", async () => {
  expect((await patchTheme()).status).toBe(200);
});

test("a write from the same origin or the dev origin passes", async () => {
  expect((await patchTheme({ origin: `http://${HOST}` })).status).toBe(200);
  expect((await patchTheme({ origin: `http://[::1]:37291`, host: "[::1]:37291" })).status).toBe(
    200,
  );
  expect((await patchTheme({ origin: DEV_WEB_ORIGIN })).status).toBe(200);
});

test("a write from another site, null, a look-alike or another loopback port is refused (cross_origin)", async () => {
  for (const origin of [
    "https://evil.example",
    "http://evil.example",
    "null",
    "http://127.0.0.1.evil.example",
    "http://127.0.0.1:37291.evil.example",
    "http://localhost:37293.evil.example",
    "http://127.0.0.1:9999",
    "http://localhost:3000",
    "https://127.0.0.1:37291",
    "not a url",
  ]) {
    await expectCode(await patchTheme({ origin }), 403, "cross_origin");
  }
  expect((await store.read()).settings.theme).not.toBe("light");
});

test("every guarded write route refuses a foreign Origin and does nothing", async () => {
  const origin = "https://evil.example";
  const json = (path: string, method: string, body?: unknown) =>
    call(path, { method, origin, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const before = await store.read();

  await expectCode(await json("/api/config/import", "POST", {}), 403, "cross_origin");
  await expectCode(await json("/api/config/restore", "POST", { file: "x" }), 403, "cross_origin");
  await expectCode(
    await json("/api/config", "PATCH", { backupDir: "/tmp/evil" }),
    403,
    "cross_origin",
  );
  await expectCode(
    await json("/api/config", "PATCH", { wallpapersDir: "/tmp/evil" }),
    403,
    "cross_origin",
  );
  await expectCode(await json("/api/system/choose-folder", "POST"), 403, "cross_origin");
  await expectCode(await json("/api/history", "DELETE"), 403, "cross_origin");
  await expectCode(await record({ origin }), 403, "cross_origin");
  await expectCode(await json("/api/config/detect-location", "POST"), 403, "cross_origin");
  await expectCode(await json("/api/services", "POST", { port: 5173 }), 403, "cross_origin");

  expect(spawned).toBe(0);
  expect(await history()).toEqual([]);
  expect(await store.read()).toEqual(before);
});

test("reads ignore Origin", async () => {
  expect((await call("/api/health", { origin: "https://evil.example" })).status).toBe(200);
});

test("the dev origin reaches the folder dialog and history", async () => {
  expect(
    (
      await call("/api/system/choose-folder", {
        method: "POST",
        origin: DEV_WEB_ORIGIN,
        type: null,
      })
    ).status,
  ).toBe(200);
  expect(spawned).toBe(1);
  expect((await record({ origin: DEV_WEB_ORIGIN })).status).toBe(204);
});

// Rule c: content type on writes with a body

test("a text/plain body is refused (unsupported_media_type) and nothing is written", async () => {
  const body = JSON.stringify({ kind: "search", value: "a" });
  await expectCode(await record({ type: "text/plain" }), 415, "unsupported_media_type");
  await expectCode(
    await record({ type: "text/plain;charset=UTF-8", body }),
    415,
    "unsupported_media_type",
  );
  await expectCode(
    await call("/api/config/import", { method: "POST", type: "text/plain", body: "{}" }),
    415,
    "unsupported_media_type",
  );
  await expectCode(
    await patchTheme({ type: "application/x-www-form-urlencoded" }),
    415,
    "unsupported_media_type",
  );
  await expectCode(await patchTheme({ type: "application/jsonp" }), 415, "unsupported_media_type");
  await expectCode(
    await patchTheme({ type: "multipart/form-data; boundary=x" }),
    415,
    "unsupported_media_type",
  );
  expect(await history()).toEqual([]);
  expect((await store.read()).settings.theme).not.toBe("light");
});

test("a body with no Content-Type is refused", async () => {
  await expectCode(await patchTheme({ type: null }), 415, "unsupported_media_type");
});

test("application/json passes, with a charset and in any case", async () => {
  expect((await record()).status).toBe(204);
  expect((await record({ type: "application/json; charset=utf-8" })).status).toBe(204);
  expect((await record({ type: "Application/JSON" })).status).toBe(204);
});

test("a write with no body needs no Content-Type", async () => {
  expect((await call("/api/system/choose-folder", { method: "POST", type: null })).status).toBe(
    200,
  );
  expect((await call("/api/history", { method: "DELETE", type: null })).status).toBe(204);
  expect((await call("/api/services/65000", { method: "DELETE", type: null })).status).not.toBe(
    415,
  );
});

test("GET is never checked for content type", async () => {
  expect((await call("/api/health", { type: "text/plain" })).status).toBe(200);
});

// Order of the rules

test("the rules run in order: Host, then Origin, then content type", async () => {
  const bad = { host: "evil.example", origin: "https://evil.example", type: "text/plain" };
  await expectCode(await patchTheme(bad), 403, "bad_host");
  await expectCode(await patchTheme({ ...bad, host: HOST }), 403, "cross_origin");
  await expectCode(
    await patchTheme({ ...bad, host: HOST, origin: DEV_WEB_ORIGIN }),
    415,
    "unsupported_media_type",
  );
});

// Host rule edge cases, through the real app

test("Host look-alikes are refused: trailing dot, 0.0.0.0, 127.0.0.2, letters in the port", async () => {
  for (const host of [
    "localhost.",
    "localhost.:5050",
    "0.0.0.0:5050",
    "127.0.0.2:5050",
    "localhost:50a0",
    "localhost:",
    "localhost:123456",
    "[::2]:5050",
    "[::1",
  ]) {
    await expectCode(await call("/api/health", { host }), 403, "bad_host");
  }
});

test("Host is case-insensitive and accepts [::1] with a port", async () => {
  expect((await call("/api/health", { host: "LOCALHOST:5050" })).status).toBe(200);
  expect((await call("/api/health", { host: "[::1]:5050" })).status).toBe(200);
  // The Origin is compared to the lower-cased Host.
  expect(
    (await patchTheme({ host: "LOCALHOST:5050", origin: "http://localhost:5050" })).status,
  ).toBe(200);
});

test("with no Host header the request URL host is used", async () => {
  const send = (url: string) => app.request(url, { headers: {} });
  expect((await send("http://localhost:5050/api/health")).status).toBe(200);
  expect((await send("http://127.0.0.1/api/health")).status).toBe(200);
  await expectCode(await send("http://evil.example/api/health"), 403, "bad_host");
});

// The dev origin exists only outside production

test("the dev origin is refused for writes in production and allowed outside it", async () => {
  const prev = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    await expectCode(await patchTheme({ origin: DEV_WEB_ORIGIN }), 403, "cross_origin");
    // The request's own origin still passes in production.
    expect((await patchTheme({ origin: `http://${HOST}` })).status).toBe(200);
    process.env.NODE_ENV = "development";
    expect((await patchTheme({ origin: DEV_WEB_ORIGIN })).status).toBe(200);
    delete process.env.NODE_ENV;
    expect((await patchTheme({ origin: DEV_WEB_ORIGIN })).status).toBe(200);
  } finally {
    if (prev === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prev;
  }
});

// Rule d: Sec-Fetch-Site

const savedNodeEnv = process.env.NODE_ENV;
afterEach(() => {
  if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = savedNodeEnv;
});

const withSite = (site: string | undefined, method = "GET") =>
  Promise.resolve(
    app.request("/api/health", {
      method,
      headers: { host: HOST, ...(site === undefined ? {} : { "sec-fetch-site": site }) },
    }),
  );

test("cross-site is refused on every method in dev and production", async () => {
  for (const env of ["development", "production"]) {
    process.env.NODE_ENV = env;
    await expectCode(await withSite("cross-site"), 403, "cross_site");
    await expectCode(await withSite("cross-site", "POST"), 403, "cross_site");
  }
});

test("same-site is refused in production (another localhost port)", async () => {
  process.env.NODE_ENV = "production";
  await expectCode(await withSite("same-site"), 403, "cross_site");
});

test("same-site is allowed in development (the Vite dev server)", async () => {
  process.env.NODE_ENV = "development";
  expect((await withSite("same-site")).status).toBe(200);
});

test("same-origin, none and a missing header pass in production", async () => {
  process.env.NODE_ENV = "production";
  for (const site of ["same-origin", "none", undefined]) {
    expect((await withSite(site)).status).toBe(200);
  }
});

// The browser rules protect `/api/*` only: a cross-site link to the dashboard must load it.

test("a cross-site or same-site GET of the dashboard document is served, not 403", async () => {
  const web = await mkdtemp(join(tmpdir(), "portyx-guard-web-"));
  try {
    await Bun.write(join(web, "index.html"), "<!doctype html><title>portyx</title>");
    const spa = createApp(store, new EventBus(), { history: new HistoryStore(dir), webDist: web });
    process.env.NODE_ENV = "production";
    for (const site of ["cross-site", "same-site"]) {
      const res = await spa.request("/", { headers: { host: HOST, "sec-fetch-site": site } });
      expect(res.status).toBe(200);
    }
    // The Host rule still runs on documents.
    const bad = await spa.request("/", { headers: { host: "evil.tld", "sec-fetch-site": "none" } });
    await expectCode(bad, 403, "bad_host");
    // The API keeps the cross-site rule.
    await expectCode(await withSite("cross-site"), 403, "cross_site");
  } finally {
    await rm(web, { recursive: true, force: true });
  }
});
