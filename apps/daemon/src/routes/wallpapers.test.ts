import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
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
  expect(body.wallpapers).toEqual(["tiny.png"]);
});

test("GET /api/wallpapers/:name serves a downscaled JPEG", async () => {
  const res = await app.request("/api/wallpapers/tiny.png");
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("image/jpeg");
  expect(res.headers.get("cache-control")).toContain("max-age");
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
