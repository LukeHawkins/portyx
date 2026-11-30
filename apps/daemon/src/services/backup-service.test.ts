import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateConfigExport } from "@daemon/routes/config-import-validation";
import { BackupService, backupFileName, isBackupFile } from "./backup-service";
import { ConfigStore } from "./config-store";

let dir: string;
let bk: string;
let store: ConfigStore;
let clock: number;

function service(keep = 3, envDir?: string): BackupService {
  return new BackupService(store, {
    validate: validateConfigExport,
    keep,
    debounceMs: 20,
    envDir: () => envDir,
    now: () => new Date(clock++),
  });
}

async function names(): Promise<string[]> {
  return (await readdir(bk).catch(() => [] as string[])).sort();
}

async function addShortcut(n: number): Promise<void> {
  await store.addShortcut({
    kind: "url",
    target: `https://e${n}.com`,
    category: "G",
    pinned: false,
  });
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-bk-cfg-"));
  bk = join(await mkdtemp(join(tmpdir(), "portyx-bk-out-")), "nested", "backups");
  store = new ConfigStore(dir);
  clock = Date.UTC(2026, 9, 31, 12, 0, 0);
  await store.patchSettings({ backupDir: bk });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
  await rm(join(bk, "..", ".."), { recursive: true, force: true });
});

test("file names are filename-safe UTC timestamps and match only our pattern", () => {
  const name = backupFileName(new Date(Date.UTC(2026, 9, 31, 12, 0, 0, 123)));
  expect(name).toBe("config-2026-10-31T12-00-00-123Z.json");
  expect(isBackupFile(name)).toBe(true);
  expect(isBackupFile("config-notes.json")).toBe(false);
  expect(isBackupFile("config.json")).toBe(false);
  expect(isBackupFile(`.${name}.abc.tmp`)).toBe(false);
});

test("writes a ConfigExport, creating the folder, with no temp file left behind", async () => {
  await addShortcut(1);
  await service().run();
  const files = await names();
  expect(files).toHaveLength(1);
  expect(isBackupFile(files[0] as string)).toBe(true);
  const doc = JSON.parse(await readFile(join(bk, files[0] as string), "utf8"));
  expect(doc.format).toBe("portyx-config");
  expect(doc.version).toBe(1);
  expect(doc.config).toEqual(JSON.parse(JSON.stringify(await store.read())));
});

test("a fresh config is never backed up: 20 settings changes leave every real backup in place", async () => {
  const s = service(20);
  await addShortcut(1);
  await s.run();
  await addShortcut(2);
  await s.run();
  const real = await names();
  expect(real).toHaveLength(2);

  // The new Mac: fresh config pointed at the same folder; settings change over and over.
  const fresh = await mkdtemp(join(tmpdir(), "portyx-bk-fresh-"));
  try {
    const freshStore = new ConfigStore(fresh);
    await freshStore.patchSettings({ backupDir: bk });
    const fs = new BackupService(freshStore, {
      validate: validateConfigExport,
      keep: 2,
      now: () => new Date(clock++),
    });
    fs.start();
    for (let i = 0; i < 20; i++) {
      await freshStore.patchSettings({ displayName: `n${i}` });
      await fs.flush();
    }
    fs.stop();
    expect(await names()).toEqual(real);
  } finally {
    await rm(fresh, { recursive: true, force: true });
  }
});

test("a corrupt config.json (defaults fallback) is never backed up over real backups", async () => {
  await addShortcut(1);
  await service().run();
  const real = await names();
  await writeFile(join(dir, "config.json"), "{corrupt");
  const reloaded = new ConfigStore(dir);
  const s = new BackupService(reloaded, { validate: validateConfigExport, envDir: () => bk });
  await s.run();
  expect(await names()).toEqual(real);
});

test("with no folder and no env it uses <config dir>/backups, created on the first backup", async () => {
  await store.patchSettings({ backupDir: null });
  const s = service();
  const def = join(dir, "backups");
  expect(await s.effectiveDir()).toBe(def);
  expect(await s.status()).toEqual({
    dir: def,
    isDefault: true,
    lastBackupAt: null,
    count: 0,
    error: null,
    restore: null,
  });
  expect(await readdir(def).catch(() => null)).toBeNull(); // not created before a backup
  await addShortcut(1);
  await s.run();
  expect(await readdir(def)).toHaveLength(1);
  expect((await s.status()).count).toBe(1);
});

test("a chosen folder and the env folder both win over the default", async () => {
  await addShortcut(1);
  await service().run();
  expect(await names()).toHaveLength(1);
  expect(await readdir(join(dir, "backups")).catch(() => null)).toBeNull();
  expect((await service().status()).isDefault).toBe(false);
  await store.patchSettings({ backupDir: null });
  const env = join(bk, "..", "env");
  const s = service(3, env);
  expect(await s.effectiveDir()).toBe(env);
  expect((await s.status()).isDefault).toBe(false);
});

test("falls back to the env folder when settings.backupDir is null", async () => {
  await store.patchSettings({ backupDir: null });
  await addShortcut(1);
  await service(3, bk).run();
  expect(await names()).toHaveLength(1);
});

test("skips the write when the newest backup already holds the same config", async () => {
  await addShortcut(1);
  const s = service();
  await s.run();
  await s.run();
  expect(await names()).toHaveLength(1);
  await addShortcut(2);
  await s.run();
  expect(await names()).toHaveLength(2);
});

test("rotates to the newest N, deletes only config-*.json, never the newest", async () => {
  await mkdir(bk, { recursive: true });
  await writeFile(join(bk, "notes.txt"), "keep");
  await writeFile(join(bk, "config-notes.json"), "keep");
  await writeFile(join(bk, "config.json"), "keep");
  const s = service(3);
  for (let i = 1; i <= 6; i++) {
    await addShortcut(i);
    await s.run();
  }
  const files = await names();
  const backups = files.filter(isBackupFile);
  expect(backups).toHaveLength(3);
  // The three newest survive: the last write is the lexicographic max.
  const last = JSON.parse(await readFile(join(bk, backups[2] as string), "utf8"));
  expect(last.config.shortcuts).toHaveLength(6);
  // Foreign files are untouched.
  expect(files).toContain("notes.txt");
  expect(files).toContain("config-notes.json");
  expect(files).toContain("config.json");
});

test("keep=1 still leaves the file just written", async () => {
  const s = service(1);
  await addShortcut(1);
  await s.run();
  await addShortcut(2);
  await s.run();
  const files = (await names()).filter(isBackupFile);
  expect(files).toHaveLength(1);
  const doc = JSON.parse(await readFile(join(bk, files[0] as string), "utf8"));
  expect(doc.config.shortcuts).toHaveLength(2);
});

test("even with keep=0 the file just written survives rotation", async () => {
  await addShortcut(1);
  await service(0).run();
  expect((await names()).filter(isBackupFile)).toHaveLength(1);
});

test("same-millisecond writes never overwrite each other", async () => {
  const s = new BackupService(store, {
    validate: validateConfigExport,
    keep: 10,
    now: () => new Date(Date.UTC(2026, 9, 31)),
  });
  await addShortcut(1);
  await s.run();
  await addShortcut(2);
  await s.run();
  expect((await names()).filter(isBackupFile)).toHaveLength(2);
});

test("a write error is recorded in the status, never thrown, and clears on success", async () => {
  // A regular file where the folder should be makes mkdir fail.
  const blocker = join(dir, "blocker");
  await writeFile(blocker, "x");
  await store.patchSettings({ backupDir: join(blocker, "sub") });
  await addShortcut(1);
  const s = service();
  await s.run();
  expect((await s.status()).error).toBeTruthy();
  await store.patchSettings({ backupDir: bk });
  await s.run();
  expect((await s.status()).error).toBeNull();
});

test("start() runs a check and then backs up after a debounced config change", async () => {
  await addShortcut(1);
  const s = service();
  s.start();
  await s.flush();
  expect(await names()).toHaveLength(1); // start-up check
  await addShortcut(2);
  await Bun.sleep(150);
  expect(await names()).toHaveLength(2);
  s.stop();
  await addShortcut(3);
  await Bun.sleep(100);
  expect(await names()).toHaveLength(2);
});

test("a failing backup never blocks a config write", async () => {
  const blocker = join(dir, "blocker");
  await writeFile(blocker, "x");
  await store.patchSettings({ backupDir: join(blocker, "sub") });
  const s = service();
  s.start();
  await addShortcut(1);
  await s.flush();
  expect((await store.read()).shortcuts).toHaveLength(1);
  s.stop();
});

test("restore is offered only for a fresh config with a backup that holds data", async () => {
  const s = service();
  // A fresh config is never backed up, so there is nothing to offer yet.
  await s.run();
  expect(await names()).toEqual([]);
  expect((await s.status()).restore).toBeNull();

  await addShortcut(1);
  await s.run();
  // Config has data now: no offer.
  expect((await s.status()).restore).toBeNull();

  // A fresh config (no shortcuts, no services) with the backup present: offered.
  const fresh = await mkdtemp(join(tmpdir(), "portyx-bk-fresh-"));
  try {
    const freshStore = new ConfigStore(fresh);
    await freshStore.patchSettings({ backupDir: bk });
    const fs = new BackupService(freshStore, { validate: validateConfigExport });
    const status = await fs.status();
    expect(status.restore).not.toBeNull();
    expect(isBackupFile(status.restore?.file as string)).toBe(true);
    expect(status.count).toBe(1);
  } finally {
    await rm(fresh, { recursive: true, force: true });
  }
});

test("a corrupt newest backup is not offered for restore", async () => {
  const s = service();
  await addShortcut(1);
  await s.run();
  await writeFile(join(bk, backupFileName(new Date(Date.UTC(2030, 0, 1)))), "{not json");
  const fresh = await mkdtemp(join(tmpdir(), "portyx-bk-fresh-"));
  try {
    const freshStore = new ConfigStore(fresh);
    await freshStore.patchSettings({ backupDir: bk });
    const candidate = await new BackupService(freshStore, {
      validate: validateConfigExport,
    }).restoreCandidate();
    expect(candidate?.config.shortcuts).toHaveLength(1);
  } finally {
    await rm(fresh, { recursive: true, force: true });
  }
});

test("a future-dated backup name cannot pin a slot and is never deleted", async () => {
  await mkdir(bk, { recursive: true });
  const future = "config-2099-01-01T00-00-00-000Z.json";
  await writeFile(join(bk, future), JSON.stringify({ format: "portyx-config", config: {} }));
  const s = service(3);
  for (let n = 1; n <= 5; n++) {
    await addShortcut(n);
    await s.run();
  }
  const files = await names();
  // 3 counted backups, and the future-dated file is kept: it is never deleted.
  expect(files).toHaveLength(4);
  expect(files).toContain(future);
});

test("a pattern-matching file that does not parse is not counted, rotated or replaced", async () => {
  await mkdir(bk, { recursive: true });
  const junk = "config-2020-01-01T00-00-00-000Z.json";
  await writeFile(join(bk, junk), "not json at all");
  const s = service(2);
  for (let n = 1; n <= 4; n++) {
    await addShortcut(n);
    await s.run();
  }
  const status = await s.status();
  expect(status.count).toBe(2);
  // Two real backups kept, and the unparseable file is left as it was.
  expect(await names()).toHaveLength(3);
  expect(await readFile(join(bk, junk), "utf8")).toBe("not json at all");
});

test("a backup file holding valid non-object JSON is not counted, rotated or replaced", async () => {
  await mkdir(bk, { recursive: true });
  const names0 = ["config-2020-01-01T00-00-00-000Z.json", "config-2020-01-02T00-00-00-000Z.json"];
  await writeFile(join(bk, names0[0] as string), "[1, 2]");
  await writeFile(join(bk, names0[1] as string), "null");
  const s = service(2);
  for (let n = 1; n <= 4; n++) {
    await addShortcut(n);
    await s.run();
  }
  const files = await names();
  for (const name of names0) expect(files).toContain(name);
  // Only the 2 real backups are kept besides the 2 uncounted files.
  expect(files).toHaveLength(4);
  const status = await s.status();
  expect(status.count).toBe(2);
});

test("the scan reads only the newest 2 x keep files: older files stay and still count", async () => {
  await mkdir(bk, { recursive: true });
  const doc = JSON.stringify({ format: "portyx-config", config: { shortcuts: [{}] } });
  const old = Array.from({ length: 6 }, (_, i) => `config-2020-01-0${i + 1}T00-00-00-000Z.json`);
  for (const name of old) await writeFile(join(bk, name), doc);
  const s = service(2);
  await addShortcut(1);
  await s.run();
  const files = await names();
  // The window is 4 files. The 2 oldest are outside it: never read, never rotated.
  expect(files).toContain(old[0] as string);
  expect(files).toContain(old[1] as string);
  expect(files).toHaveLength(4);
  expect((await s.status()).count).toBe(4);
});

test("a backup with a config text over the cap is not counted, rotated or replaced", async () => {
  await mkdir(bk, { recursive: true });
  const big = "config-2020-01-01T00-00-00-000Z.json";
  const text = JSON.stringify({
    format: "portyx-config",
    config: { settings: { displayName: "x".repeat(3 * 1024 * 1024) } },
  });
  await writeFile(join(bk, big), text);
  const s = service(2);
  for (let n = 1; n <= 4; n++) {
    await addShortcut(n);
    await s.run();
  }
  expect((await s.status()).count).toBe(2);
  expect(await readFile(join(bk, big), "utf8")).toBe(text);
});

test("the same config with another key order is still the same backup", async () => {
  await addShortcut(1);
  const s = service(3);
  await s.run();
  const [name] = await names();
  const saved = JSON.parse(await readFile(join(bk, name as string), "utf8")) as {
    config: Record<string, unknown>;
  };
  saved.config = Object.fromEntries(Object.entries(saved.config).reverse());
  await writeFile(join(bk, name as string), JSON.stringify(saved));
  await s.run();
  expect(await names()).toHaveLength(1);
});
