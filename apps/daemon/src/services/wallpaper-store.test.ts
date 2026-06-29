import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WallpaperStore } from "./wallpaper-store";

// A valid 1x1 PNG — small enough to embed, real enough for `sips` to process.
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
  "base64",
);

let srcDir: string;
let cacheDir: string;

beforeEach(async () => {
  srcDir = await mkdtemp(join(tmpdir(), "portyx-wp-src-"));
  cacheDir = await mkdtemp(join(tmpdir(), "portyx-wp-cache-"));
});

afterEach(async () => {
  await rm(srcDir, { recursive: true, force: true });
  await rm(cacheDir, { recursive: true, force: true });
});

test("list returns only supported image files, sorted, ignoring dirs and other files", async () => {
  await writeFile(join(srcDir, "b.jpg"), "x");
  await writeFile(join(srcDir, "a.PNG"), "x");
  await writeFile(join(srcDir, "notes.txt"), "x");
  await mkdir(join(srcDir, "Subdir"));

  const store = new WallpaperStore(srcDir, cacheDir);
  expect(await store.list()).toEqual(["a.PNG", "b.jpg"]);
});

test("list returns [] when the source dir is unconfigured or missing", async () => {
  expect(await new WallpaperStore(null, cacheDir).list()).toEqual([]);
  expect(await new WallpaperStore(join(srcDir, "nope"), cacheDir).list()).toEqual([]);
});

test("optimised rejects path traversal and nested paths", async () => {
  const store = new WallpaperStore(srcDir, cacheDir);
  expect(await store.optimised("../secret.jpg")).toBeNull();
  expect(await store.optimised("nested/x.jpg")).toBeNull();
  expect(await store.optimised("")).toBeNull();
});

test("optimised rejects unsupported extensions and missing files", async () => {
  const store = new WallpaperStore(srcDir, cacheDir);
  expect(await store.optimised("notes.txt")).toBeNull();
  expect(await store.optimised("missing.jpg")).toBeNull();
});

test("optimised downscales to a cached JPEG and reuses the cache on repeat calls", async () => {
  await writeFile(join(srcDir, "tiny.png"), TINY_PNG);
  const store = new WallpaperStore(srcDir, cacheDir);

  const first = await store.optimised("tiny.png");
  expect(first).not.toBeNull();
  expect(first?.contentType).toBe("image/jpeg");
  const produced = Bun.file(first?.path ?? "");
  expect(await produced.exists()).toBe(true);
  expect(produced.size).toBeGreaterThan(0);

  // Same source → same content-addressed cache path, served without reprocessing.
  const second = await store.optimised("tiny.png");
  expect(second?.path).toBe(first?.path);
});
