import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import {
  ConfigStore,
  EventBus,
  type RuntimeLoader,
  WIDGET_FRAME_CSS,
  WidgetStore,
} from "@daemon/services";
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

/** A stub frame runtime: the real one comes from the web build. */
const RUNTIME_JS = "/* stub runtime */window.__portyxKit={};";
const RUNTIME_VERSION = createHash("sha256").update(RUNTIME_JS).digest("hex").slice(0, 16);
const stubRuntime: RuntimeLoader = async () => ({
  runtime: { js: RUNTIME_JS, version: RUNTIME_VERSION },
});
const missingRuntime: RuntimeLoader = async () => ({
  error:
    "the widget runtime (widget-runtime.js) is missing from this build: build the web app again",
});

function build(options: { webDist?: string; widgetRuntime?: RuntimeLoader } = {}): Hono {
  return createApp(config, bus, { widgets, widgetRuntime: stubRuntime, ...options });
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
    runtime: stubRuntime,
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
  expect(body.widgets[1]?.frameUrl).toMatch(/^\/widgets\/crypto\/frame\?v=[0-9a-f]{16}$/);
  expect(body.widgets[0]).toMatchObject({ manifest: null, frameUrl: null, enabled: true });
  expect(body.widgets[0]?.error).toBe(
    "widget.json is not valid JSON (JSON Parse error: Expected '}')",
  );
});

async function frameUrl(id = "crypto"): Promise<string> {
  return ((await list()).widgets.find((w) => w.id === id)?.frameUrl ?? "") as string;
}

/** The inline blocks of a frame document: the style, the runtime script tag and the inline script. */
function parts(html: string) {
  const style = /<style>([\s\S]*?)<\/style>/.exec(html);
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1] as string);
  const external = [...html.matchAll(/<script src="([^"]*)"><\/script>/g)].map((m) => m[1]);
  return { style: style?.[1] as string, inline, external };
}

const sha = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

test("GET /widgets/<id>/frame serves one HTML document with the runtime script and the inline widget", async () => {
  await widget("crypto", TILE, '{"title":"Coin <b>\\"x\\""}');
  const res = await app.request(await frameUrl());
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
  const html = await res.text();
  expect(html.startsWith("<!doctype html>")).toBe(true);
  expect(html).toContain('<div id="root" data-widget-id="crypto"');
  // The title is escaped in the attribute and in <title>.
  expect(html).toContain('data-widget-title="Coin &lt;b&gt;&quot;x&quot;"');
  expect(html).not.toContain("<b>");
  const { style, inline, external } = parts(html);
  expect(style).toBe(WIDGET_FRAME_CSS);
  expect(external).toEqual([`/widgets/runtime.js?v=${RUNTIME_VERSION}`]);
  // The runtime is not inlined; the one inline script is the widget.
  expect(html).not.toContain("stub runtime");
  expect(inline).toHaveLength(1);
  expect(inline[0]).toContain("window.__portyxWidget=");
  expect(inline[0]).not.toMatch(/\bexport\b/);
  // Order: the runtime first, then the widget.
  expect(html.indexOf("<script src=")).toBeLessThan(html.indexOf("<script>("));
});

test("the frame CSP is exact, and its hashes match the inline content byte for byte", async () => {
  await widget("crypto");
  const res = await app.request(await frameUrl(), { headers: { host: "127.0.0.1:5180" } });
  const html = await res.text();
  const { style, inline } = parts(html);
  expect(res.headers.get("content-security-policy")).toBe(
    [
      "default-src 'none'",
      `script-src http://127.0.0.1:5180/widgets/runtime.js ${sha(inline[0] as string)}`,
      `style-src ${sha(style)}`,
      "img-src data: blob:",
      "connect-src 'none'",
      "font-src 'none'",
      "frame-ancestors 'self'",
      "base-uri 'none'",
      "form-action 'none'",
    ].join("; "),
  );
  // No unsafe source, no wildcard, no 'self' (a sandboxed frame has an opaque origin).
  const csp = res.headers.get("content-security-policy") as string;
  for (const bad of ["unsafe", "*", "'self'; ", "script-src 'self'"]) {
    expect(csp.replace("frame-ancestors 'self'", "")).not.toContain(bad);
  }
});

test("a widget with </script> or <!-- in its text cannot end its script early", async () => {
  await widget(
    "evil",
    `export default function Tile() { return <div>{"</script><img src=x onerror=alert(1)><!--"}</div>; }`,
  );
  const res = await app.request(await frameUrl("evil"));
  const html = await res.text();
  const { inline } = parts(html);
  expect(inline).toHaveLength(1);
  expect(html.match(/<\/script>/gi)).toHaveLength(2);
  expect(html).not.toContain("<!--");
  expect(inline[0]).toContain("<\\/script><img");
  expect(res.headers.get("content-security-policy")).toContain(sha(inline[0] as string));
});

test("frame headers: SAMEORIGIN for this route only, framing allowed by CSP, nosniff, immutable only for its own version", async () => {
  await widget("crypto");
  const url = await frameUrl();
  const res = await app.request(url);
  expect(res.headers.get("x-frame-options")).toBe("SAMEORIGIN");
  expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'self'");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  const path = url.split("?")[0] as string;
  const current = await res.text();
  for (const other of [path, `${path}?v=stale`]) {
    const res2 = await app.request(other);
    expect(res2.status).toBe(200);
    expect(res2.headers.get("cache-control")).toBe("no-store");
    expect(await res2.text()).toBe(current);
  }
});

test("the frame v changes when the widget, the title, the runtime or the frame template changes", async () => {
  await widget("crypto");
  const first = await frameUrl();
  // The title is part of the document, so a new title is a new v (the tile is unchanged).
  await widget("crypto", TILE, '{"title":"Other"}');
  await widgets.reload();
  const retitled = await frameUrl();
  expect(retitled).not.toBe(first);
  // A new runtime is a new v.
  const newRuntime: RuntimeLoader = async () => ({
    runtime: { js: "x", version: "feedfacefeedface" },
  });
  widgets = new WidgetStore({ dir: rice, runtime: newRuntime });
  app = build({ widgetRuntime: newRuntime });
  const rerun = await frameUrl();
  expect(rerun).not.toBe(retitled);
  // A new tile is a new v.
  await widget("crypto", `${TILE}// changed\n`, '{"title":"Other"}');
  await widgets.reload();
  expect(await frameUrl()).not.toBe(rerun);
  // The current v is cached for a year; the earlier v is served with no-store.
  const current = await app.request(await frameUrl());
  expect(current.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  for (const old of [first, retitled, rerun]) {
    const res = await app.request(old);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
  }
});

test("the dashboard page and the API keep DENY and frame-ancestors 'none'; the page may frame only itself", async () => {
  const dist = join(root, "dist");
  await mkdir(dist);
  await writeFile(join(dist, "index.html"), "<!doctype html><title>spa</title>");
  await widget("crypto");
  app = build({ webDist: dist });
  const home = await app.request("/");
  expect(home.headers.get("x-frame-options")).toBe("DENY");
  const csp = home.headers.get("content-security-policy") as string;
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("frame-src 'self'");
  expect(csp).toContain("default-src 'none'");
  expect(csp).toContain("script-src 'self'");
  const api = await app.request("/api/widgets");
  expect(api.headers.get("x-frame-options")).toBe("DENY");
  // The frame route is the only one that differs.
  const frame = await app.request(await frameUrl());
  expect(frame.headers.get("x-frame-options")).toBe("SAMEORIGIN");
});

test("an unknown id, a bad id, a disabled widget, a failed widget and the old module path are 404", async () => {
  await widget("good");
  await widget("off");
  await widget("broken", "export const x = 1;");
  await list();
  await app.request("/api/config", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ disabledWidgets: ["off"] }),
  });
  expect((await app.request(await frameUrl("good"))).status).toBe(200);
  for (const path of [
    "/widgets/nope/frame",
    "/widgets/broken/frame",
    "/widgets/off/frame",
    "/widgets/Good/frame",
    "/widgets/..%2Fconfig/frame",
    "/widgets/good.js",
    "/widgets/good.js?v=abc",
    "/widgets/good",
    "/widgets/good/",
    "/widgets/good/frame/x",
    "/widgets/good/other",
    "/widgets/a/b/frame",
    "/widgets/",
  ]) {
    const res = await app.request(path);
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "widget not found", code: "not_found" });
  }
});

test("/widgets is answered before the SPA catch-all, which still serves everything else", async () => {
  const dist = join(root, "dist");
  await mkdir(dist);
  await writeFile(join(dist, "index.html"), "<!doctype html><title>spa</title>");
  await widget("crypto");
  app = build({ webDist: dist });
  const frame = await app.request(await frameUrl());
  expect(frame.headers.get("content-type")).toContain("text/html");
  expect(await frame.text()).not.toContain("<title>spa</title>");
  const miss = await app.request("/widgets/nope/frame");
  expect(miss.status).toBe(404);
  expect(await miss.text()).not.toContain("<title>spa</title>");
  const home = await app.request("/");
  expect(await home.text()).toContain("<title>spa</title>");
});

test("GET /widgets/runtime.js serves the runtime as JavaScript, cross-origin readable, immutable for its own version", async () => {
  const res = await app.request(`/widgets/runtime.js?v=${RUNTIME_VERSION}`);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
  expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  expect(res.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(await res.text()).toBe(RUNTIME_JS);
  for (const path of ["/widgets/runtime.js", "/widgets/runtime.js?v=stale"]) {
    const other = await app.request(path);
    expect(other.status).toBe(200);
    expect(other.headers.get("cache-control")).toBe("no-cache");
    expect(await other.text()).toBe(RUNTIME_JS);
  }
  // A widget frame keeps CORP same-origin: only the runtime is cross-origin readable.
  await widget("crypto");
  const frame = await app.request(await frameUrl());
  expect(frame.headers.get("cross-origin-resource-policy")).toBe("same-origin");
});

test("a missing runtime is a clear 503 for the frame and the runtime, and the widget lists an error", async () => {
  await widget("crypto");
  widgets = new WidgetStore({ dir: rice, runtime: missingRuntime });
  app = build({ widgetRuntime: missingRuntime });
  const info = (await list()).widgets[0];
  expect(info?.frameUrl).toMatch(/^\/widgets\/crypto\/frame\?v=/);
  expect(info?.error).toContain("widget runtime");
  for (const path of [info?.frameUrl as string, "/widgets/runtime.js"]) {
    const res = await app.request(path);
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { error: string; code: string };
    expect(body.code).toBe("runtime_missing");
    expect(body.error).toContain("widget-runtime.js");
  }
  // An unknown widget is still a 404, not a 503.
  expect((await app.request("/widgets/nope/frame")).status).toBe(404);
});

test("the request guard: a same-origin frame GET passes; cross-site, same-site and foreign-host ones do not", async () => {
  await widget("crypto");
  const url = await frameUrl();
  const ok = await app.request(url, {
    headers: { "sec-fetch-site": "same-origin", "sec-fetch-dest": "iframe" },
  });
  expect(ok.status).toBe(200);
  expect((await app.request(url, { headers: { "sec-fetch-site": "none" } })).status).toBe(200);
  const cross = await app.request(url, { headers: { "sec-fetch-site": "cross-site" } });
  expect(cross.status).toBe(403);
  expect(((await cross.json()) as { code: string }).code).toBe("cross_site");
  const rebind = await app.request(url, { headers: { host: "evil.example:5050" } });
  expect(rebind.status).toBe(403);
  expect(((await rebind.json()) as { code: string }).code).toBe("bad_host");
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const same = await app.request(url, { headers: { "sec-fetch-site": "same-site" } });
    expect(same.status).toBe(403);
    expect(((await same.json()) as { code: string }).code).toBe("cross_site");
  } finally {
    if (before === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before;
  }
  // The dashboard page itself is still reachable cross-site (a plain link).
  expect((await app.request("/", { headers: { "sec-fetch-site": "cross-site" } })).status).not.toBe(
    403,
  );
});

test("the runtime exemption from the cross-site rule covers exactly GET /widgets/runtime.js", async () => {
  await widget("crypto");
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    for (const site of ["cross-site", "same-site"]) {
      const headers = { "sec-fetch-site": site };
      // The runtime loads from a sandboxed frame (opaque origin).
      const runtime = await app.request(`/widgets/runtime.js?v=${RUNTIME_VERSION}`, { headers });
      expect(runtime.status).toBe(200);
      expect((await app.request("/widgets/runtime.js", { headers, method: "HEAD" })).status).toBe(
        200,
      );
      // Everything else under /widgets/ keeps the rule.
      for (const path of [
        await frameUrl(),
        "/widgets/runtime.js/",
        "/widgets/runtime.js/frame",
        "/widgets/Runtime.js",
        "/widgets/runtime.json",
        "/widgets/runtime",
        "/widgets/crypto.js",
        "/widgets//runtime.js",
        "/widgets/",
      ]) {
        const res = await app.request(path, { headers });
        expect(res.status).toBe(403);
        expect(((await res.json()) as { code: string }).code).toBe("cross_site");
      }
      // A write to the runtime path is not exempt.
      const post = await app.request("/widgets/runtime.js", { headers, method: "POST" });
      expect(post.status).toBe(403);
    }
    // The Host rule still applies to the runtime.
    const rebind = await app.request("/widgets/runtime.js", { headers: { host: "evil.example" } });
    expect(rebind.status).toBe(403);
    expect(((await rebind.json()) as { code: string }).code).toBe("bad_host");
    // The API keeps the rule.
    const api = await app.request("/api/widgets", { headers: { "sec-fetch-site": "cross-site" } });
    expect(api.status).toBe(403);
  } finally {
    if (before === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before;
  }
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

test("with widgets off, the list is empty with disabledBy, and a frame is a 404", async () => {
  await widget("crypto");
  const url = await frameUrl();
  expect(url).toContain("/widgets/crypto/frame");
  widgets = new WidgetStore({ dir: rice, off: true });
  app = build();
  expect(await list()).toEqual({
    dir: join(rice, "widgets"),
    widgets: [],
    disabledBy: "PORTYX_WIDGETS",
  });
  expect((await app.request(url)).status).toBe(404);
  expect((await app.request("/widgets/crypto/frame")).status).toBe(404);
});

test("with widgets off, runtime.js is a 404 with and without v, and for HEAD", async () => {
  widgets = new WidgetStore({ dir: rice, off: true });
  app = build();
  for (const path of [
    "/widgets/runtime.js",
    `/widgets/runtime.js?v=${RUNTIME_VERSION}`,
    "/widgets/runtime.js?v=stale",
  ]) {
    const res = await app.request(path);
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("stub runtime");
  }
  expect((await app.request("/widgets/runtime.js", { method: "HEAD" })).status).toBe(404);
});
