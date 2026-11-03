import { afterAll, afterEach, beforeAll, beforeEach, expect, mock, spyOn, test } from "bun:test";
import * as realFs from "node:fs/promises";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Fake read errors on `config.json` only. Every other path uses the real fs.
const real = { ...realFs };
let failWith: string | null = null;

let ConfigStore: typeof import("./config-store").ConfigStore;
let defaultConfig: typeof import("./config-store").defaultConfig;

beforeAll(async () => {
  mock.module("node:fs/promises", () => ({
    ...real,
    open: (async (path: string, ...rest: unknown[]) => {
      if (failWith && String(path).endsWith("config.json")) {
        throw Object.assign(new Error(failWith), { code: failWith });
      }
      return (real.open as (...a: unknown[]) => unknown)(path, ...rest);
    }) as typeof real.open,
  }));
  const mod = await import("./config-store");
  ConfigStore = mod.ConfigStore;
  defaultConfig = mod.defaultConfig;
});

afterAll(() => {
  failWith = null;
  mock.module("node:fs/promises", () => real);
});

let dir: string;
let errors: ReturnType<typeof spyOn>;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-retry-"));
  errors = spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  failWith = null;
  errors.mockRestore();
  await rm(dir, { recursive: true, force: true });
});

const aside = async () => (await readdir(dir)).filter((n) => /\.(corrupt|rejected)-/.test(n));

for (const code of ["ETIMEDOUT", "EBUSY", "EDEADLK"]) {
  test(`a ${code} read error is a retry: the healthy config is never moved aside`, async () => {
    const text = JSON.stringify({ ...defaultConfig(), shortcuts: [] });
    await writeFile(join(dir, "config.json"), text);
    const store = new ConfigStore(dir);
    await store.read();
    failWith = code;
    // A write runs `guardUnseenEdit`, which reads the file: the error must not move it aside.
    await store.patchSettings({ displayName: "a" });
    failWith = null;
    expect(await aside()).toEqual([]);
    expect(await readFile(join(dir, "config.json"), "utf8")).toContain('"displayName": "a"');
    expect((await store.reloadFromDisk()).status).toBe("unchanged");
  });

  test(`a ${code} read error at start does not load defaults over the file`, async () => {
    await writeFile(
      join(dir, "config.json"),
      JSON.stringify({ settings: { displayName: "kept" } }),
    );
    failWith = code;
    const store = new ConfigStore(dir);
    await expect(store.read()).rejects.toThrow();
    failWith = null;
    expect(await aside()).toEqual([]);
  });
}

test("an EACCES read error is still unusable", async () => {
  await writeFile(join(dir, "config.json"), JSON.stringify({ settings: {} }));
  failWith = "EACCES";
  const store = new ConfigStore(dir);
  await store.read();
  failWith = null;
  expect(store.warnings.map((w) => w.code)).toContain("config_recovered");
});
