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
  await wait(60); // the start-up check writes the first backup
  const base = (await files()).length;
  await put("theme.css", "a");
  for (let i = 0; i < 5; i++) s.noteRiceChange();
  expect(await files()).toHaveLength(base); // not yet: it waits for the debounce time
  await wait(150);
  expect(await files()).toHaveLength(base + 1);
});

test("rice backups are never closer than the minimum interval", async () => {
  const s = service({ debounceMs: 10, riceMinIntervalMs: 400 });
  s.start();
  await wait(60);
  const base = (await files()).length;
  await put("theme.css", "a");
  s.noteRiceChange();
  await wait(80);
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
