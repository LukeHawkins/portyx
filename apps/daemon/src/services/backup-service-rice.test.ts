import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateConfigExport } from "@daemon/routes/config-import-validation";
import type { ConfigExport } from "@shared";
import { BackupService } from "./backup-service";
import { ConfigStore } from "./config-store";

let root: string;
let rice: string;
let bk: string;
let store: ConfigStore;
let clock: number;
const services: BackupService[] = [];

function service(options: { debounceMs?: number; riceMinIntervalMs?: number } = {}): BackupService {
  const s = new BackupService(store, {
    validate: validateConfigExport,
    debounceMs: options.debounceMs ?? 20,
    riceMinIntervalMs: options.riceMinIntervalMs ?? 60_000,
    riceDir: () => rice,
    now: () => new Date(clock++),
  });
  services.push(s);
  return s;
}

async function files(): Promise<string[]> {
  return (await readdir(bk).catch(() => [] as string[])).sort();
}

async function read(name: string): Promise<ConfigExport> {
  return JSON.parse(await readFile(join(bk, name), "utf8")) as ConfigExport;
}

async function put(relative: string, content: string): Promise<void> {
  const path = join(rice, relative);
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, content);
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls until the backup folder holds `n` files (at most 5 s), for slow CI runners. */
async function untilFiles(n: number): Promise<void> {
  for (let i = 0; i < 100 && (await files()).length < n; i++) await wait(50);
}

/** Wait until the start-up check has written its first backup. A fixed wait is too short on a slow runner. */
async function firstBackup(): Promise<void> {
  const end = Date.now() + 4000;
  while ((await files()).length === 0 && Date.now() < end) await wait(10);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "portyx-bk-rice-"));
  rice = join(root, "rice");
  bk = join(root, "backups");
  await mkdir(rice);
  store = new ConfigStore(join(root, "config"));
  clock = Date.UTC(2026, 10, 8, 12, 0, 0);
  await store.patchSettings({ backupDir: bk });
  await store.addShortcut({ kind: "url", target: "https://e.com", category: "G", pinned: false });
});

afterEach(async () => {
  for (const s of services.splice(0)) s.stop();
  await rm(root, { recursive: true, force: true });
});

test("a backup holds theme.css and the widget files, and never guides or other files", async () => {
  await put("theme.css", "body{}");
  await put("widgets/w/tile.tsx", "T");
  await put("widgets/w/widget.json", "{}");
  await put("AGENTS.md", "guide");
  await put("CLAUDE.md", "guide");
  await put("widgets/portyx.d.ts", "types");
  await put("widgets/w/extra.txt", "x");
  await service().run();
  const [name] = await files();
  const saved = await read(name as string);
  expect(saved.rice?.files.map((f) => f.path)).toEqual([
    "theme.css",
    "widgets/w/tile.tsx",
    "widgets/w/widget.json",
  ]);
  expect(saved.rice?.files[0]?.content).toBe("body{}");
});

test("a backup of a Mac with no rice holds an empty bundle", async () => {
  await rm(rice, { recursive: true });
  await service().run();
  expect((await read((await files())[0] as string)).rice).toEqual({ files: [] });
});

test("a rice change alone writes a new backup, and the same rice does not", async () => {
  const s = service();
  await put("theme.css", "one");
  await s.run();
  await s.run();
  expect(await files()).toHaveLength(1);
  await put("theme.css", "two");
  await s.run();
  const names = await files();
  expect(names).toHaveLength(2);
  expect((await read(names[1] as string)).rice?.files[0]?.content).toBe("two");
  await s.run();
  expect(await files()).toHaveLength(2);
});

test("an older backup with no rice matches a Mac with no rice files", async () => {
  const s = service();
  await s.run();
  const [name] = await files();
  const old = await read(name as string);
  delete old.rice;
  await writeFile(join(bk, name as string), JSON.stringify(old));
  await s.run();
  expect(await files()).toHaveLength(1);
  // Once a rice file exists, the next backup is written.
  await put("theme.css", "x");
  await s.run();
  expect(await files()).toHaveLength(2);
});

test("noteRiceChange does nothing before start()", async () => {
  const s = service({ debounceMs: 10 });
  await put("theme.css", "x");
  s.noteRiceChange();
  await wait(80);
  expect(await files()).toEqual([]);
});

test("noteRiceChange writes one backup after the debounce time, for a burst of changes", async () => {
  const s = service({ debounceMs: 40 });
  s.start();
  await firstBackup(); // the start-up check writes the first backup
  const base = (await files()).length;
  await put("theme.css", "a");
  for (let i = 0; i < 5; i++) s.noteRiceChange();
  expect(await files()).toHaveLength(base); // not yet: it waits for the debounce time
  await untilFiles(base + 1); // poll, so a slow CI runner does not fail a fixed wait
  await wait(100);
  expect(await files()).toHaveLength(base + 1); // still one: the burst made one backup
});

test("rice backups are never closer than the minimum interval", async () => {
  const s = service({ debounceMs: 10, riceMinIntervalMs: 400 });
  s.start();
  await firstBackup();
  const base = (await files()).length;
  await put("theme.css", "a");
  s.noteRiceChange();
  await untilFiles(base + 1);
  expect(await files()).toHaveLength(base + 1);
  // A second change right away: its backup waits for the interval to pass. The clock moves on
  // by more than the replace window, so the second backup is a new file.
  clock += 11 * 60_000;
  await put("theme.css", "b");
  s.noteRiceChange();
  await wait(150);
  expect(await files()).toHaveLength(base + 1);
  await wait(450);
  expect(await files()).toHaveLength(base + 2);
  expect((await read((await files())[base + 1] as string)).rice?.files[0]?.content).toBe("b");
});

test("a change that arrives while a rice backup waits joins it", async () => {
  const s = service({ debounceMs: 80 });
  s.start();
  await wait(120);
  const base = (await files()).length;
  await put("theme.css", "first");
  s.noteRiceChange();
  await wait(30);
  await put("theme.css", "second");
  s.noteRiceChange();
  await wait(200);
  const names = await files();
  expect(names).toHaveLength(base + 1);
  expect((await read(names.at(-1) as string)).rice?.files[0]?.content).toBe("second");
});

test("stop() cancels a waiting rice backup", async () => {
  const s = service({ debounceMs: 60 });
  s.start();
  await wait(40);
  const base = (await files()).length;
  await put("theme.css", "a");
  s.noteRiceChange();
  s.stop();
  await wait(150);
  expect(await files()).toHaveLength(base);
});

test("a restore candidate with a bad rice bundle is not offered", async () => {
  const s = service();
  await s.run();
  const [name] = await files();
  const saved = await read(name as string);
  saved.rice = { files: [{ path: "../x", content: "y" }] };
  await writeFile(join(bk, name as string), JSON.stringify(saved));
  // Fresh config on the other side: nothing is offered from an invalid file.
  const other = new ConfigStore(join(root, "config2"));
  await other.patchSettings({ backupDir: bk });
  const t = new BackupService(other, { validate: validateConfigExport, riceDir: () => rice });
  expect((await t.status()).restore).toBeNull();
});

async function names(): Promise<string[]> {
  return await files();
}

test("rice changes in quick succession replace the newest rice backup, and keep the older restore points", async () => {
  const s = service();
  await s.run(); // a backup before any rice change
  const first = await names();
  expect(first).toHaveLength(1);
  await put("theme.css", "one");
  await s.run(true);
  const afterOne = await names();
  expect(afterOne).toHaveLength(2);
  for (let i = 2; i <= 6; i++) {
    clock += 60_000; // one minute later, as an AI edit does
    await put("theme.css", `edit ${i}`);
    await s.run(true);
  }
  const all = await names();
  // The backup from before the rice changes stays. All rice edits share one more file.
  expect(all).toHaveLength(2);
  expect(all).toContain(first[0] as string);
  const newest = await read(all.at(-1) as string);
  expect(newest.rice?.files[0]?.content).toBe("edit 6");
});

test("a rice backup is added, not replaced, when the newest one is 10 minutes old or more", async () => {
  const s = service();
  await s.run();
  await put("theme.css", "one");
  await s.run(true);
  clock += 10 * 60_000;
  await put("theme.css", "two");
  await s.run(true);
  expect(await names()).toHaveLength(3);
});

test("a rice backup never replaces a backup that a config change wrote", async () => {
  const s = service();
  await s.run();
  await put("theme.css", "one");
  await s.run(true);
  await store.addShortcut({ kind: "url", target: "https://e2.com", category: "G", pinned: false });
  await s.run(); // a config backup: newest now
  await put("theme.css", "two");
  await s.run(true);
  // The config backup stays, and the rice change added a file next to it.
  expect(await names()).toHaveLength(4);
});

test("a rice change with a changed config does not replace a backup", async () => {
  const s = service();
  await s.run();
  await put("theme.css", "one");
  await s.run(true);
  await store.addShortcut({ kind: "url", target: "https://e2.com", category: "G", pinned: false });
  await put("theme.css", "two");
  await s.run(true);
  expect(await names()).toHaveLength(3);
});

test("a rice-only Mac (no shortcuts, no services) is backed up, and an empty one is not", async () => {
  const fresh = new ConfigStore(join(root, "config-fresh"));
  await fresh.patchSettings({ backupDir: bk });
  const s = new BackupService(fresh, {
    validate: validateConfigExport,
    debounceMs: 20,
    riceDir: () => rice,
    now: () => new Date(clock++),
  });
  await s.run();
  expect(await files()).toEqual([]);
  await put("widgets/w/tile.tsx", "T");
  await s.run();
  const [name] = await files();
  expect(name).toBeDefined();
  expect((await read(name as string)).rice?.files.map((f) => f.path)).toEqual([
    "widgets/w/tile.tsx",
  ]);
});

test("a rice-only backup is offered for restore on a fresh Mac", async () => {
  const fresh = new ConfigStore(join(root, "config-fresh"));
  await fresh.patchSettings({ backupDir: bk });
  const a = new BackupService(fresh, {
    validate: validateConfigExport,
    riceDir: () => rice,
    now: () => new Date(clock++),
  });
  await put("theme.css", "x");
  await a.run();
  const other = new ConfigStore(join(root, "config-other"));
  await other.patchSettings({ backupDir: bk });
  const t = new BackupService(other, { validate: validateConfigExport, riceDir: () => root });
  expect((await t.status()).restore?.file).toBe((await files())[0] as string);
});

test("a fresh config with rice files written here gets no restore offer from its own backup", async () => {
  const fresh = new ConfigStore(join(root, "config-fresh"));
  await fresh.patchSettings({ backupDir: bk });
  const s = new BackupService(fresh, {
    validate: validateConfigExport,
    riceDir: () => rice,
    now: () => new Date(clock++),
  });
  // First run: `portyx init` or an AI writes rice files before the welcome card is done.
  await put("theme.css", "x");
  await s.run(true);
  expect(await files()).toHaveLength(1);
  expect((await s.status()).restore).toBeNull();
});

test("a real backup is still offered on a fresh config that has local rice files", async () => {
  await put("theme.css", "x");
  await service().run();
  const other = new ConfigStore(join(root, "config-other"));
  await other.patchSettings({ backupDir: bk });
  const t = new BackupService(other, { validate: validateConfigExport, riceDir: () => rice });
  expect((await t.status()).restore?.file).toBe((await files())[0] as string);
});

test("a rice change after onboarding still backs up", async () => {
  const s = service();
  await s.run();
  expect(await files()).toHaveLength(1);
  await put("theme.css", "body{}");
  await s.run(true);
  const all = await files();
  expect(all).toHaveLength(2);
  expect((await read(all.at(-1) as string)).rice?.files.map((f) => f.path)).toEqual(["theme.css"]);
});

async function shortcutCount(name: string): Promise<number> {
  return (await read(name)).config.shortcuts.length;
}

async function resetToFresh(): Promise<void> {
  for (const sc of (await store.read()).shortcuts) await store.removeShortcut(sc.id);
}

test("a reset (fresh) config with rice files is not backed up while a real backup exists", async () => {
  await put("theme.css", "body{}");
  const s = service();
  await s.run();
  const [real] = await files();
  await resetToFresh();
  // 25 rice changes while the config is fresh: no empty backup is written, the real one stays.
  for (let i = 0; i < 25; i++) {
    clock += 20 * 60_000;
    await put("theme.css", `body{--x:${i}}`);
    await s.run(true);
  }
  expect(await files()).toEqual([real as string]);
  expect(await shortcutCount(real as string)).toBe(1);
  // The restore offer points at the real backup.
  expect((await s.status()).restore?.file).toBe(real as string);
});

test("fresh backups made before a real one never rotate it away, and go first", async () => {
  const fresh = new ConfigStore(join(root, "config-fresh"));
  await fresh.patchSettings({ backupDir: bk });
  const keep = 3;
  const mk = (st: ConfigStore) =>
    new BackupService(st, {
      validate: validateConfigExport,
      debounceMs: 20,
      keep,
      riceDir: () => rice,
      now: () => new Date(clock++),
    });
  const emptyService = mk(fresh);
  // With no real backup, fresh backups are written (a rice-only Mac) and rotate among themselves.
  for (let i = 0; i < 5; i++) {
    clock += 20 * 60_000;
    await put("theme.css", `v${i}`);
    await emptyService.run(true);
  }
  expect(await files()).toHaveLength(keep);
  // A real backup arrives, then more fresh state: the real one is kept at the limit.
  clock += 20 * 60_000;
  const realService = mk(store);
  await realService.run();
  const all = await files();
  expect(all).toHaveLength(keep);
  const counts = await Promise.all(all.map(shortcutCount));
  expect(counts.filter((n) => n > 0)).toHaveLength(1);
  // Real backups now fill the limit, and fresh ones are the first to go.
  for (let i = 0; i < 4; i++) {
    clock += 20 * 60_000;
    await store.addShortcut({
      kind: "url",
      target: `https://e${i}.com`,
      category: "G",
      pinned: false,
    });
    await realService.run();
  }
  const after = await Promise.all((await files()).map(shortcutCount));
  expect(after).toHaveLength(keep);
  expect(after.every((n) => n > 0)).toBe(true);
});

test("restoreCandidate prefers the newest backup with a real config over a newer rice-only one", async () => {
  const s = service();
  await put("theme.css", "x");
  await s.run();
  const [real] = await files();
  // A newer backup of a fresh config that holds rice files (written by an older daemon).
  const body = JSON.parse(await readFile(join(bk, real as string), "utf8")) as ConfigExport;
  body.config = { ...body.config, shortcuts: [], services: [] };
  body.exportedAt = new Date(clock + 60_000).toISOString();
  const newer = `config-${new Date(clock + 60_000).toISOString().replace(/[:.]/g, "-")}.json`;
  await writeFile(join(bk, newer), JSON.stringify(body));
  clock += 5 * 60_000;
  await resetToFresh();
  expect((await s.status()).restore?.file).toBe(real as string);
});

test("a chain of rice backups is measured from its first backup, so 5-minute edits do not slide the window", async () => {
  const s = service();
  await s.run(); // base backup
  for (let i = 0; i < 30; i++) {
    clock += 5 * 60_000; // an edit every 5 minutes for 2.5 hours
    await put("widgets/w/tile.tsx", `T${i}`);
    await s.run(true);
  }
  // One base file, and one rice file for each 10-minute chain (about 15), not 1 or 2 in all.
  const n = (await files()).length;
  expect(n).toBeGreaterThanOrEqual(12);
  expect(n).toBeLessThanOrEqual(17);
});

test("rotation removes fresh backups before a real one, even when the real one is older", async () => {
  const keep = 3;
  const s = new BackupService(store, {
    validate: validateConfigExport,
    debounceMs: 20,
    keep,
    riceDir: () => rice,
    now: () => new Date(clock++),
  });
  await put("theme.css", "x");
  await s.run();
  const [oldReal] = await files();
  // Two newer backups of a fresh config (as an older daemon wrote them).
  const body = JSON.parse(await readFile(join(bk, oldReal as string), "utf8")) as ConfigExport;
  body.config = { ...body.config, shortcuts: [], services: [] };
  for (const minutes of [1, 2]) {
    const at = new Date(clock + minutes * 60_000).toISOString();
    await writeFile(join(bk, `config-${at.replace(/[:.]/g, "-")}.json`), JSON.stringify(body));
  }
  clock += 10 * 60_000;
  await store.addShortcut({ kind: "url", target: "https://e2.com", category: "G", pinned: false });
  await s.run();
  const all = await files();
  expect(all).toHaveLength(keep);
  expect(all).toContain(oldReal as string);
  expect((await Promise.all(all.map(shortcutCount))).filter((n) => n > 0)).toHaveLength(2);
});
