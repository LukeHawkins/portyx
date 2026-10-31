import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import { ConfigStore, EventBus, WallpaperStore } from "@daemon/services";
import type { WallpaperListResponse } from "@shared";
import type { Hono } from "hono";

// A valid 1x1 PNG — small enough to embed, real enough for `sips` to process.
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
  "base64",
);

let srcDir: string;
let cacheDir: string;
let configDir: string;
let app: Hono;

beforeEach(async () => {
  srcDir = await mkdtemp(join(tmpdir(), "portyx-wp-src-"));
  cacheDir = await mkdtemp(join(tmpdir(), "portyx-wp-cache-"));
  configDir = await mkdtemp(join(tmpdir(), "portyx-wp-cfg-"));
  await writeFile(join(srcDir, "tiny.png"), TINY_PNG);
  app = createApp(new ConfigStore(configDir), new EventBus(), {
    wallpapers: new WallpaperStore(srcDir, cacheDir),
  });
});

afterEach(async () => {
  await rm(srcDir, { recursive: true, force: true });
  await rm(cacheDir, { recursive: true, force: true });
  await rm(configDir, { recursive: true, force: true });
});

test("GET /api/wallpapers lists the available filenames", async () => {
  const res = await app.request("/api/wallpapers");
  expect(res.status).toBe(200);
  const body = (await res.json()) as WallpaperListResponse;
  expect(body).toEqual({ dir: srcDir, wallpapers: ["tiny.png"], error: null });
});

test("GET /api/wallpapers reports a missing or non-directory folder as an error, not a 500", async () => {
  const missing = new WallpaperStore(join(srcDir, "nope"), cacheDir);
  const notDir = new WallpaperStore(join(srcDir, "tiny.png"), cacheDir);
  const unreadable = new WallpaperStore(join(srcDir, "locked"), cacheDir);
  await mkdir(join(srcDir, "locked"), { mode: 0o000 });
  const expected = [
    [missing, "not_found"],
    [notDir, "not_a_directory"],
    [unreadable, "unreadable"],
  ] as const;
  for (const [wallpapers, error] of expected) {
    const a = createApp(new ConfigStore(configDir), new EventBus(), { wallpapers });
    const res = await a.request("/api/wallpapers");
    expect(res.status).toBe(200);
    const body = (await res.json()) as WallpaperListResponse;
    expect(body.error).toBe(error);
    expect(body.wallpapers).toEqual([]);
  }
  await chmod(join(srcDir, "locked"), 0o700); // so afterEach can remove it
});

test("a PATCHed wallpapersDir is used by the next list, with no restart", async () => {
  const other = await mkdtemp(join(tmpdir(), "portyx-wp-other-"));
  const prevCache = process.env.PORTYX_CACHE_DIR;
  const prevDir = process.env.WALLPAPERS_DIR;
  process.env.PORTYX_CACHE_DIR = cacheDir;
  process.env.WALLPAPERS_DIR = srcDir;
  try {
    await writeFile(join(other, "other.png"), TINY_PNG);
    const live = createApp(new ConfigStore(configDir), new EventBus());
    const first = (await (await live.request("/api/wallpapers")).json()) as WallpaperListResponse;
    expect(first.wallpapers).toEqual(["tiny.png"]); // env fallback
    const patch = await live.request("/api/config", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallpapersDir: other }),
    });
    expect(patch.status).toBe(200);
    const next = (await (await live.request("/api/wallpapers")).json()) as WallpaperListResponse;
    expect(next).toEqual({ dir: other, wallpapers: ["other.png"], error: null });
    expect((await live.request("/api/wallpapers/other.png")).status).toBe(200);
    expect((await live.request("/api/wallpapers/tiny.png")).status).toBe(404);
  } finally {
    if (prevCache === undefined) delete process.env.PORTYX_CACHE_DIR;
    else process.env.PORTYX_CACHE_DIR = prevCache;
    if (prevDir === undefined) delete process.env.WALLPAPERS_DIR;
    else process.env.WALLPAPERS_DIR = prevDir;
    await rm(other, { recursive: true, force: true });
  }
});

test("PATCH /api/config with wallpapersDir is refused from a foreign Origin", async () => {
  const patch = (origin?: string) =>
    app.request("/api/config", {
      method: "PATCH",
      headers: { "content-type": "application/json", ...(origin ? { origin } : {}) },
      body: JSON.stringify({ wallpapersDir: srcDir }),
    });
  expect((await patch("https://evil.example")).status).toBe(403);
  expect((await patch("http://localhost:37293")).status).toBe(200);
  expect((await patch()).status).toBe(200);
  // Settings that do not touch the folder are not guarded.
  const other = await app.request("/api/config", {
    method: "PATCH",
    headers: { "content-type": "application/json", origin: "https://evil.example" },
    body: JSON.stringify({ theme: "light" }),
  });
  expect(other.status).toBe(200);
});

test("GET /api/wallpapers/:name serves a downscaled JPEG", async () => {
  const res = await app.request("/api/wallpapers/tiny.png");
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("image/jpeg");
  expect(res.headers.get("cache-control")).toBe("no-cache");
  expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(0);
});

test("GET /api/wallpapers/:name 404s on path traversal", async () => {
  // `..%2F` decodes to `../secret.png`; the store's basename check must reject it.
  const res = await app.request("/api/wallpapers/..%2Fsecret.png");
  expect(res.status).toBe(404);
});

test("GET /api/wallpapers/:name 404s for an unknown file", async () => {
  const res = await app.request("/api/wallpapers/missing.png");
  expect(res.status).toBe(404);
});

test("GET /api/wallpapers/:name rejects traversal, absolute paths and symlinks out of the folder", async () => {
  const outside = await mkdtemp(join(tmpdir(), "portyx-wp-outside-"));
  try {
    await writeFile(join(outside, "secret.png"), TINY_PNG);
    await symlink(join(outside, "secret.png"), join(srcDir, "link.png"));
    await symlink(outside, join(srcDir, "linkdir"));
    const paths = [
      "../secret.png",
      "..%2Fsecret.png",
      "%2e%2e%2fsecret.png",
      encodeURIComponent(join(outside, "secret.png")),
      "linkdir%2Fsecret.png",
      "link.png",
      "tiny.png%00.png",
    ];
    for (const p of paths) {
      const res = await app.request(`/api/wallpapers/${p}`);
      expect(res.status).toBe(404);
    }
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});

test("images revalidate: ETag, no-cache, and 304 on If-None-Match", async () => {
  const res = await app.request("/api/wallpapers/tiny.png");
  const etag = res.headers.get("etag");
  expect(etag).toBeString();
  expect(res.headers.get("cache-control")).toBe("no-cache");
  const again = await app.request("/api/wallpapers/tiny.png", {
    headers: { "if-none-match": etag ?? "" },
  });
  expect(again.status).toBe(304);
  expect(again.headers.get("etag")).toBe(etag);
  const stale = await app.request("/api/wallpapers/tiny.png", {
    headers: { "if-none-match": '"other"' },
  });
  expect(stale.status).toBe(200);
});

test("the same filename in a different folder gets a different ETag", async () => {
  const other = await mkdtemp(join(tmpdir(), "portyx-wp-other-"));
  try {
    await writeFile(join(other, "tiny.png"), TINY_PNG);
    const a = await new WallpaperStore(srcDir, cacheDir).optimised("tiny.png");
    const b = await new WallpaperStore(other, cacheDir).optimised("tiny.png");
    expect(a?.etag).toBeString();
    expect(a?.etag).not.toBe(b?.etag);
  } finally {
    await rm(other, { recursive: true, force: true });
  }
});
