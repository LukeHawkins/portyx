import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import { buildInfo, embeddedSpa, registerBuild } from "@daemon/build-info";
import { ConfigStore, EventBus } from "@daemon/services";

// The compiled binary reads embedded files through `$bunfs` paths; Bun.file reads
// real disk paths the same way, so a manifest of temp files stands in for it.
let dir: string;
let spa: Record<string, string>;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-embedded-"));
  await mkdir(join(dir, "assets"));
  await writeFile(join(dir, "index.html"), '<div id="root"></div>', "utf8");
  await writeFile(join(dir, "assets", "index-abc.js"), `console.log("${"x".repeat(2048)}")`);
  spa = {
    "index.html": join(dir, "index.html"),
    "assets/index-abc.js": join(dir, "assets", "index-abc.js"),
  };
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function embeddedApp() {
  return createApp(new ConfigStore(join(dir, "cfg")), new EventBus(), { embeddedSpa: spa });
}

test("an embedded asset is served with its type and the immutable cache header", async () => {
  const res = await embeddedApp().request("/assets/index-abc.js");
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("javascript");
  expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  expect(await res.text()).toContain("console.log");
});

test("the embedded favicon files are served with their image types", async () => {
  const files: Record<string, string> = {
    "favicon.svg": "image/svg+xml",
    "favicon-32.png": "image/png",
    "apple-touch-icon.png": "image/png",
  };
  for (const name of Object.keys(files)) {
    await writeFile(join(dir, name), "icon");
    spa[name] = join(dir, name);
  }
  const app = embeddedApp();
  for (const [name, type] of Object.entries(files)) {
    const res = await app.request(`/${name}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain(type);
    expect(res.headers.get("cache-control")).toBe("no-cache");
  }
});

test("an embedded asset is compressed when the client accepts gzip", async () => {
  const res = await embeddedApp().request("/assets/index-abc.js", {
    headers: { "accept-encoding": "gzip" },
  });
  expect(res.headers.get("content-encoding")).toBe("gzip");
});

test("the root and client routes get index.html, never cached", async () => {
  const app = embeddedApp();
  for (const path of ["/", "/settings/anything", "/index.html"]) {
    const res = await app.request(path);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(await res.text()).toContain('id="root"');
  }
});

test("unknown API paths stay a real 404", async () => {
  expect((await embeddedApp().request("/api/nope")).status).toBe(404);
});

test("prototype keys and malformed paths fall back to index.html", async () => {
  const app = embeddedApp();
  for (const path of ["/constructor", "/__proto__", "/%E0%A4%A"]) {
    const res = await app.request(path);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('id="root"');
  }
});

test("webDist wins over an embedded SPA (PORTYX_WEB_DIST override)", async () => {
  const disk = join(dir, "disk");
  await mkdir(disk);
  await writeFile(join(disk, "index.html"), "<p>from disk</p>", "utf8");
  const app = createApp(new ConfigStore(join(dir, "cfg")), new EventBus(), {
    webDist: disk,
    embeddedSpa: spa,
  });
  expect(await (await app.request("/")).text()).toContain("from disk");
});

test("a source run has no build registration; the binary entry registers one", () => {
  expect(buildInfo()).toEqual({ version: "dev", commit: null, compiled: false });
  expect(embeddedSpa()).toBeNull();
  try {
    registerBuild({ version: "1.2.3", commit: "abc1234", spa });
    expect(buildInfo()).toEqual({ version: "1.2.3", commit: "abc1234", compiled: true });
    expect(embeddedSpa()).toBe(spa);
  } finally {
    registerBuild(null);
  }
});

test("a missing hashed asset is a 404, not index.html under the immutable header", async () => {
  const res = await embeddedApp().request("/assets/index-old.js");
  expect(res.status).toBe(404);
  expect(res.headers.get("cache-control")).toBeNull();
});

test("a PORTYX_WEB_DIST path with a trailing slash still serves files", async () => {
  const app = createApp(new ConfigStore(join(dir, "cfg")), new EventBus(), {
    webDist: `${dir}/`,
  });
  const res = await app.request("/assets/index-abc.js");
  expect(res.status).toBe(200);
  expect(await res.text()).toContain("console.log");
});
