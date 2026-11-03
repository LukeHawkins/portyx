import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import {
  chmod,
  lstat,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { validateLiveConfig } from "@daemon/routes/config-import-validation";
import {
  ConfigStore,
  DataFolderReadOnlyError,
  defaultConfig,
  resolveDisplayName,
  writeFileAtomic,
  writeJsonAtomic,
} from "./config-store";

let dir: string;
let errors: ReturnType<typeof spyOn>;
const file = () => join(dir, "config.json");

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-polish-"));
  errors = spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  errors.mockRestore();
  await chmod(dir, 0o755).catch(() => {});
  await rm(dir, { recursive: true, force: true });
});

const names = async (part: string) => (await readdir(dir)).filter((n) => n.includes(part));
const badShortcut = {
  id: "a",
  kind: "bogus",
  target: "https://x.test",
  category: "G",
  pinned: false,
};

function validated(): ConfigStore {
  const store = new ConfigStore(dir);
  store.setExternalValidator(validateLiveConfig);
  return store;
}

test("start-up runs the live validator: an out-of-range interval is made to fit, not loaded raw", async () => {
  await writeFile(file(), JSON.stringify({ settings: { intervals: { services: 1 } } }));
  const config = await validated().read();
  expect(config.settings.intervals.services).toBeGreaterThanOrEqual(1000);
});

test("a refused edit at start loads defaults, warns, and is kept as .rejected before the next write", async () => {
  const text = JSON.stringify({ shortcuts: [badShortcut] });
  await writeFile(file(), text);
  const store = validated();
  expect((await store.read()).shortcuts).toEqual([]);
  const [warning] = store.warnings;
  expect(warning?.code).toBe("config_edit_ignored");
  expect(warning?.message).toContain("config.shortcuts[0]");
  // Nothing moved yet: the edit is still the user's file.
  expect(await readFile(file(), "utf8")).toBe(text);
  expect(await names(".rejected-")).toEqual([]);

  await store.patchSettings({ displayName: "x" });
  const kept = await names(".rejected-");
  expect(kept).toHaveLength(1);
  expect(kept[0]).toMatch(/^config\.json\.rejected-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/);
  expect(await readFile(join(dir, kept[0] as string), "utf8")).toBe(text);
  expect(store.warnings[0]).toMatchObject({ code: "config_edit_ignored", file: kept[0] });
  // The next successful write clears it.
  await store.patchSettings({ displayName: "y" });
  expect(store.warnings).toEqual([]);
});

test("a refused live edit is kept before a later write; a valid edit clears the warning", async () => {
  const store = validated();
  await store.patchSettings({ displayName: "a" });
  const text = JSON.stringify({ shortcuts: [badShortcut] });
  await writeFile(file(), text);
  expect((await store.reloadFromDisk()).status).toBe("invalid");
  expect(store.warnings.map((w) => w.code)).toEqual(["config_edit_ignored"]);
  await writeFile(file(), JSON.stringify({ settings: { displayName: "fixed" } }));
  expect((await store.reloadFromDisk()).status).toBe("reloaded");
  expect(store.warnings).toEqual([]);
  await store.patchSettings({ displayName: "b" });
  expect(await names(".rejected-")).toEqual([]);

  await writeFile(file(), text);
  await store.reloadFromDisk();
  await store.patchSettings({ displayName: "c" });
  const kept = await names(".rejected-");
  expect(kept).toHaveLength(1);
  expect(await readFile(join(dir, kept[0] as string), "utf8")).toBe(text);
});

test("an invalid JSON live edit also records the warning", async () => {
  const store = validated();
  await store.patchSettings({ displayName: "a" });
  await writeFile(file(), "{ nope");
  await store.reloadFromDisk();
  expect(store.warnings[0]?.code).toBe("config_edit_ignored");
});

test("a read error that is not a parse or shape failure never moves a file aside or loads defaults", async () => {
  // A symlink loop makes open() fail with ELOOP, as EMFILE or EIO would.
  await symlink(file(), file());
  const store = new ConfigStore(dir);
  await expect(store.read()).rejects.toThrow();
  expect((await lstat(file())).isSymbolicLink()).toBe(true);
  expect(await names(".corrupt-")).toEqual([]);
  expect(store.warnings).toEqual([]);
  // The error passes: the next read loads the healthy file.
  await unlink(file());
  await writeFile(file(), JSON.stringify({ settings: { displayName: "kept" } }));
  expect((await store.read()).settings.displayName).toBe("kept");
});

test("when moving a corrupt file aside fails, a warning says it was left in place", async () => {
  await writeFile(file(), "{ truncated");
  await chmod(dir, 0o555);
  const store = new ConfigStore(dir);
  await store.read();
  const [warning] = store.warnings.filter((w) => w.code === "config_recovered");
  expect(warning?.message).toContain("left in place");
  expect(warning?.file).toBeUndefined();
  await chmod(dir, 0o755);
  expect(await readFile(file(), "utf8")).toBe("{ truncated");
});

test("writeFileAtomic and writeJsonAtomic throw DataFolderReadOnlyError on a read-only folder", async () => {
  await chmod(dir, 0o555);
  await expect(writeFileAtomic(dir, join(dir, "a.txt"), "x")).rejects.toBeInstanceOf(
    DataFolderReadOnlyError,
  );
  await expect(writeJsonAtomic(dir, join(dir, "a.json"), {})).rejects.toBeInstanceOf(
    DataFolderReadOnlyError,
  );
});

test("config_read_only clears when a health probe finds the folder writable again", async () => {
  const store = new ConfigStore(dir);
  await store.read();
  await chmod(dir, 0o555);
  await expect(store.patchSettings({ displayName: "x" })).rejects.toBeInstanceOf(
    DataFolderReadOnlyError,
  );
  expect((await store.healthWarnings()).map((w) => w.code)).toEqual(["config_read_only"]);
  await chmod(dir, 0o755);
  expect(await store.healthWarnings()).toEqual([]);
});

test("fresh-install defaults: no location label, existing configs keep London", async () => {
  expect(defaultConfig().settings.location.label).toBe("");
  expect(typeof defaultConfig().settings.location.lat).toBe("number");
  await writeFile(file(), JSON.stringify({ settings: { theme: "light" } }));
  expect((await new ConfigStore(dir).read()).settings.location.label).toBe("London");
});

test("display name is the first word of the full name, else the login name", () => {
  expect(resolveDisplayName(() => "Luke Hawkins\n")).toBe("Luke");
  const login = resolveDisplayName(() => {
    throw new Error("no id");
  });
  expect(login).not.toBe("");
  expect(resolveDisplayName(() => "  \n")).toBe(login);
});

test("an existing config without a display name keeps the login name", async () => {
  await writeFile(file(), JSON.stringify({ settings: { theme: "light" } }));
  expect((await new ConfigStore(dir).read()).settings.displayName).toBe(userInfo().username);
});
