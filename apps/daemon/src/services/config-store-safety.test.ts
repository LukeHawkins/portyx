import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigStore, defaultConfig } from "./config-store";

let dir: string;
let errors: ReturnType<typeof spyOn>;
const file = () => join(dir, "config.json");

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-safety-"));
  errors = spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  errors.mockRestore();
  await chmod(dir, 0o755).catch(() => {});
  await rm(dir, { recursive: true, force: true });
});

const corruptFiles = async () => (await readdir(dir)).filter((n) => n.includes(".corrupt-"));

test("defaults for a fresh install: manual location, light pairing, welcome card", () => {
  const d = defaultConfig();
  expect(d.settings.location.auto).toBe(false);
  expect(d.settings.background.lightGradient).toBe("mist");
  expect(d.settings.onboarded).toBe(false);
});

test("an existing config gets no light pairing and counts as onboarded", async () => {
  await writeFile(file(), JSON.stringify({ settings: { background: { gradient: "dusk" } } }));
  const { settings } = await new ConfigStore(dir).read();
  expect(settings.background.lightGradient).toBeUndefined();
  expect(settings.onboarded).toBe(true);
  await writeFile(file(), JSON.stringify({ settings: { onboarded: false } }));
  expect((await new ConfigStore(dir).read()).settings.onboarded).toBe(false);
});

for (const [label, content] of [
  ["truncated", '{ "services": [ {"id"'],
  ["wrong shape", JSON.stringify({ services: "nope" })],
  ["an array", "[]"],
  ["empty", ""],
] as const) {
  test(`a ${label} config.json is moved aside, never lost, and a warning is recorded`, async () => {
    await writeFile(file(), content);
    const store = new ConfigStore(dir);
    const config = await store.read();
    expect(config.settings).toEqual(defaultConfig().settings);
    const moved = await corruptFiles();
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatch(/^config\.json\.corrupt-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/);
    expect(await readFile(join(dir, moved[0] as string), "utf8")).toBe(content);
    expect(store.warnings).toEqual([
      expect.objectContaining({ code: "config_recovered", file: moved[0] }),
    ]);
    expect(JSON.stringify(store.warnings)).not.toContain(dir);
    expect(errors.mock.calls).toHaveLength(1);
    // The warning stays until the next successful write.
    expect(store.warnings).toHaveLength(1);
    await store.patchSettings({ displayName: "x" });
    expect(store.warnings).toEqual([]);
    expect(await corruptFiles()).toEqual(moved);
  });
}

test("a FIFO named config.json cannot block the daemon and is moved aside", async () => {
  execFileSync("mkfifo", [file()]);
  const store = new ConfigStore(dir);
  const config = await Promise.race([store.read(), Bun.sleep(3000).then(() => "blocked" as const)]);
  expect(config).not.toBe("blocked");
  expect(store.warnings[0]?.code).toBe("config_recovered");
  expect(await corruptFiles()).toHaveLength(1);
});

test("a valid config.json is not moved and raises no warning", async () => {
  await writeFile(file(), JSON.stringify({ services: [] }));
  const store = new ConfigStore(dir);
  await store.read();
  expect(await corruptFiles()).toEqual([]);
  expect(store.warnings).toEqual([]);
});

test("a read-only folder: warning at start, 503 read_only on write, one line, no stack", async () => {
  await chmod(dir, 0o555);
  const store = new ConfigStore(dir);
  await store.read();
  expect(store.warnings.map((w) => w.code)).toEqual(["config_read_only"]);
  let thrown: unknown;
  try {
    await store.patchSettings({ displayName: "x" });
  } catch (err) {
    thrown = err;
  }
  const res = (thrown as { getResponse(): Response }).getResponse();
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({
    error: "The data folder cannot be written, so changes are not saved.",
    code: "read_only",
  });
  for (const call of errors.mock.calls) {
    expect(call).toHaveLength(1);
    expect(String(call[0])).not.toContain("\n");
  }
  // Read-only clears when a write works again.
  await chmod(dir, 0o755);
  await store.patchSettings({ displayName: "y" });
  expect(store.warnings).toEqual([]);
});

test("a write that fails leaves the own-write hash alone, so the file is still reloaded", async () => {
  const store = new ConfigStore(dir);
  await store.patchSettings({ displayName: "first" });
  const before = await readFile(file(), "utf8");
  await chmod(dir, 0o555);
  const failing = defaultConfig();
  failing.settings.displayName = "never saved";
  await expect(store.write(failing)).rejects.toBeDefined();
  await chmod(dir, 0o755);
  // An outside edit whose content equals the failed write must still count as a change.
  await writeFile(file(), `${JSON.stringify(failing, null, 2)}\n`);
  expect((await store.reloadFromDisk()).status).toBe("reloaded");
  expect(before).not.toBe(await readFile(file(), "utf8"));
});
