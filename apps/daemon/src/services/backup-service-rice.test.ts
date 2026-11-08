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
  // A second change right away: its backup waits for the interval to pass.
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
