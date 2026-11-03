import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { chmod, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateLiveConfig } from "../routes/config-import-validation";
import { ConfigStore, resolveDisplayName } from "./config-store";

let dir: string;
let errors: ReturnType<typeof spyOn>;
const file = () => join(dir, "config.json");
const rejectedFiles = async () => (await readdir(dir)).filter((n) => n.includes(".rejected-"));
const codes = (s: ConfigStore) => s.warnings.map((w) => w.code);
const BAD = '{"services":[],"shortcuts":[],"settings":{"intervals":{"services":"nope"}}}';

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-edits-"));
  errors = spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  errors.mockRestore();
  await chmod(file(), 0o644).catch(() => {});
  await rm(dir, { recursive: true, force: true });
});

async function ready(): Promise<ConfigStore> {
  const s = new ConfigStore(dir);
  s.setExternalValidator(validateLiveConfig);
  await s.read();
  await s.patchSettings({ searchHistory: false });
  return s;
}

test("1: an oversized edit is refused with a warning and kept on the next write", async () => {
  const s = await ready();
  const big = JSON.stringify({
    services: [],
    shortcuts: [],
    settings: {},
    pad: "x".repeat(1_100_000),
  });
  await writeFile(file(), big);
  expect((await s.reloadFromDisk()).status).toBe("invalid");
  expect(codes(s)).toContain("config_edit_ignored");
  await s.patchSettings({ searchHistory: true });
  expect(await rejectedFiles()).toHaveLength(1);
});

test("1: an unreadable edit is refused with a warning and kept", async () => {
  if (process.getuid?.() === 0) return;
  const s = await ready();
  await writeFile(file(), '{"services":[]}');
  await chmod(file(), 0o000);
  expect((await s.reloadFromDisk()).status).toBe("invalid");
  expect(codes(s)).toContain("config_edit_ignored");
  await s.patchSettings({ searchHistory: true });
  expect(await rejectedFiles()).toHaveLength(1);
});

test("2: a config.json symlink loop at start is moved aside, not retried for ever", async () => {
  await symlink(file(), file());
  const s = new ConfigStore(dir);
  const config = await s.read();
  expect(config.services).toEqual([]);
  expect(await s.read()).toBe(config);
});

test("3: a write before the watcher reload keeps a valid edit aside with a warning", async () => {
  const s = await ready();
  const edit = JSON.parse(await Bun.file(file()).text());
  edit.settings.searchHistory = true;
  edit.settings.name = "EditedByHand";
  await writeFile(file(), JSON.stringify(edit));
  await s.patchSettings({ searchHistory: false });
  expect(await rejectedFiles()).toHaveLength(1);
  expect(codes(s)).toContain("config_edit_ignored");
});

test("3: a write before the watcher reload keeps an invalid edit aside", async () => {
  const s = await ready();
  await writeFile(file(), BAD);
  await s.patchSettings({ searchHistory: true });
  expect(await rejectedFiles()).toHaveLength(1);
  expect(codes(s)).toContain("config_edit_ignored");
});

test("4: saving the same refused edit again warns and keeps it again", async () => {
  const s = await ready();
  await writeFile(file(), BAD);
  expect((await s.reloadFromDisk()).status).toBe("invalid");
  await s.patchSettings({ searchHistory: true });
  await s.patchSettings({ searchHistory: false });
  expect(codes(s)).not.toContain("config_edit_ignored");
  await writeFile(file(), BAD);
  expect((await s.reloadFromDisk()).status).toBe("invalid");
  expect(codes(s)).toContain("config_edit_ignored");
  await s.patchSettings({ searchHistory: true });
  expect(await rejectedFiles()).toHaveLength(2);
});

test("5: a Last, First full name gives the first name", () => {
  expect(resolveDisplayName(() => "Hawkins, Luke\n")).toBe("Luke");
  expect(resolveDisplayName(() => "Hawkins, Luke James")).toBe("Luke");
  expect(resolveDisplayName(() => "Luke Hawkins")).toBe("Luke");
  expect(resolveDisplayName(() => "Sammy Davis, Jr.")).toBe("Sammy");
  expect(resolveDisplayName(() => "Luke Hawkins, PhD")).toBe("Luke");
  expect(resolveDisplayName(() => "Luke.")).toBe("Luke");
  expect(resolveDisplayName(() => "Van Dyke, Dick")).toBe("Dick");
  expect(resolveDisplayName(() => "de la Cruz, Juan")).toBe("Juan");
  expect(resolveDisplayName(() => "García Márquez, Gabriel")).toBe("Gabriel");
  expect(resolveDisplayName(() => "Davis, Sammy, Jr.")).toBe("Sammy");
});
