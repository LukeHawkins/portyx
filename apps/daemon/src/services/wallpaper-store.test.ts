import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SIPS_BIN, WallpaperStore } from "./wallpaper-store";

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

// ─── Hardening ────────────────────────────────────────────────────────────────

/** A fake `sips`: logs each run, waits, then copies the source to the `--out` path. */
async function fakeSips(delaySeconds: string): Promise<{ bin: string; log: string }> {
  const bin = join(srcDir, "fake-sips.sh");
  const log = join(srcDir, "sips.log");
  await writeFile(
    bin,
    `#!/bin/bash\necho run >> "${log}"\nsleep ${delaySeconds}\ncp "\${@:$#-2:1}" "\${@: -1}"\n`,
    { mode: 0o755 },
  );
  return { bin, log };
}

test("sips is called by absolute path", () => {
  expect(SIPS_BIN).toBe("/usr/bin/sips");
});

test("a sips run that outlives its timeout is killed and the request fails", async () => {
  await writeFile(join(srcDir, "a.png"), TINY_PNG);
  const { bin } = await fakeSips("5");
  const store = new WallpaperStore(srcDir, cacheDir, { sipsBin: bin, sipsTimeoutMs: 150 });
  const started = Date.now();
  await expect(store.optimised("a.png")).rejects.toThrow(/timed out/);
  expect(Date.now() - started).toBeLessThan(3_000);
});

test("parallel requests for one uncached image run sips once", async () => {
  await writeFile(join(srcDir, "a.png"), TINY_PNG);
  const { bin, log } = await fakeSips("0.3");
  const store = new WallpaperStore(srcDir, cacheDir, { sipsBin: bin });
  const results = await Promise.all(Array.from({ length: 5 }, () => store.optimised("a.png")));
  expect(new Set(results.map((r) => r?.path)).size).toBe(1);
  const runs = (await Bun.file(log).text()).trim().split("\n");
  expect(runs).toHaveLength(1);
});

test("optimised copies of wallpapers no longer in the listing are pruned", async () => {
  await writeFile(join(srcDir, "a.png"), TINY_PNG);
  await writeFile(join(srcDir, "b.png"), TINY_PNG);
  const { bin } = await fakeSips("0");
  const store = new WallpaperStore(srcDir, cacheDir, { sipsBin: bin });
  const a = await store.optimised("a.png");
  const b = await store.optimised("b.png");
  expect((await readdir(cacheDir)).length).toBe(2);
  await rm(join(srcDir, "a.png"));
  await writeFile(join(srcDir, "c.png"), TINY_PNG);
  await store.optimised("c.png"); // a new conversion triggers the prune
  const left = await readdir(cacheDir);
  expect(left).not.toContain(`${a?.etag.replaceAll('"', "")}.jpg`);
  expect(left).toContain(`${b?.etag.replaceAll('"', "")}.jpg`);
  expect(left.length).toBe(2);
});

test("the cache folder is created with mode 0700", async () => {
  await writeFile(join(srcDir, "a.png"), TINY_PNG);
  const { bin } = await fakeSips("0");
  const sub = join(cacheDir, "nested", "wallpapers");
  const store = new WallpaperStore(srcDir, sub, { sipsBin: bin });
  await store.optimised("a.png");
  expect((await stat(sub)).mode & 0o777).toBe(0o700);
});

test("an existing cache folder with looser permissions is tightened to 0700", async () => {
  await writeFile(join(srcDir, "a.png"), TINY_PNG);
  const { bin } = await fakeSips("0");
  await chmod(cacheDir, 0o755);
  await new WallpaperStore(srcDir, cacheDir, { sipsBin: bin }).optimised("a.png");
  expect((await stat(cacheDir)).mode & 0o777).toBe(0o700);
});

test("listing and serving agree on symlinks: only an in-folder target is listed and served", async () => {
  const outside = await mkdtemp(join(tmpdir(), "portyx-wp-outside-"));
  try {
    await mkdir(join(srcDir, "sub"));
    await writeFile(join(srcDir, "real.png"), TINY_PNG);
    await writeFile(join(srcDir, "sub", "deep.png"), TINY_PNG);
    await writeFile(join(outside, "secret.png"), TINY_PNG);
    await symlink(join(srcDir, "real.png"), join(srcDir, "alias.png")); // in folder: allowed
    await symlink(join(outside, "secret.png"), join(srcDir, "out.png")); // outside: refused
    await symlink(join(srcDir, "sub", "deep.png"), join(srcDir, "deep.png")); // subfolder: refused
    await symlink(join(srcDir, "gone.png"), join(srcDir, "dangling.png")); // dangling: refused
    const store = new WallpaperStore(srcDir, cacheDir);
    const listed = await store.list();
    expect(listed).toEqual(["alias.png", "real.png"]);
    for (const name of ["alias.png", "real.png"])
      expect(await store.optimised(name)).not.toBeNull();
    for (const name of ["out.png", "deep.png", "dangling.png"]) {
      expect(await store.optimised(name)).toBeNull();
    }
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});
