import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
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

test("listing reports the dir and the three error kinds", async () => {
  await writeFile(join(srcDir, "a.png"), "x");
  expect(await new WallpaperStore(srcDir, cacheDir).listing()).toEqual({
    dir: srcDir,
    wallpapers: ["a.png"],
    error: null,
  });
  expect(await new WallpaperStore(null, cacheDir).listing()).toEqual({
    dir: null,
    wallpapers: [],
    error: null,
  });
  const missing = join(srcDir, "nope");
  expect((await new WallpaperStore(missing, cacheDir).listing()).error).toBe("not_found");
  const file = join(srcDir, "a.png");
  expect((await new WallpaperStore(file, cacheDir).listing()).error).toBe("not_a_directory");
  const locked = join(srcDir, "locked");
  await mkdir(locked, { mode: 0o000 });
  const res = await new WallpaperStore(locked, cacheDir).listing();
  expect(res.error).toBe("unreadable");
  expect(res.dir).toBe(locked);
  await chmod(locked, 0o700); // so afterEach can remove it
});

test("a changed folder takes effect on the next call, no restart", async () => {
  const other = await mkdtemp(join(tmpdir(), "portyx-wp-other-"));
  try {
    await writeFile(join(srcDir, "one.png"), "x");
    await writeFile(join(other, "two.png"), "x");
    let current = srcDir;
    const store = new WallpaperStore(() => current, cacheDir);
    expect(await store.list()).toEqual(["one.png"]);
    current = other;
    expect(await store.list()).toEqual(["two.png"]);
  } finally {
    await rm(other, { recursive: true, force: true });
  }
});

test("optimised refuses absolute paths, encoded traversal and symlinks out of the folder", async () => {
  const outside = await mkdtemp(join(tmpdir(), "portyx-wp-outside-"));
  try {
    await writeFile(join(outside, "secret.png"), TINY_PNG);
    await symlink(join(outside, "secret.png"), join(srcDir, "link.png"));
    await symlink(outside, join(srcDir, "linkdir"));
    const store = new WallpaperStore(srcDir, cacheDir);
    expect(await store.optimised(join(outside, "secret.png"))).toBeNull();
    expect(await store.optimised("..")).toBeNull();
    expect(await store.optimised("../secret.png")).toBeNull();
    expect(await store.optimised("..%2Fsecret.png")).toBeNull();
    expect(await store.optimised("linkdir/secret.png")).toBeNull();
    expect(await store.optimised("link.png")).toBeNull();
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});
