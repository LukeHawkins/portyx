import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmod, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateConfigExport } from "@daemon/routes/config-import-validation";
import { AiTokenStore } from "./ai-token-store";
import { BackupService, backupErrorMessage } from "./backup-service";
import { ConfigStore } from "./config-store";
import { HistoryStore } from "./history-store";
import { TodoStore } from "./todo-store";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "portyx-modes-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const mode = async (p: string) => (await stat(p)).mode & 0o777;

test("config.json is 0600 and the folders it creates are 0700", async () => {
  const dir = join(root, "outer", "cfg");
  const store = new ConfigStore(dir);
  await store.addShortcut({ kind: "url", target: "https://a.com", category: "G", pinned: false });
  expect(await mode(join(dir, "config.json"))).toBe(0o600);
  expect(await mode(dir)).toBe(0o700);
  expect(await mode(join(root, "outer"))).toBe(0o700);
  expect((await readdir(dir)).filter((n) => n.endsWith(".tmp"))).toEqual([]);
});

test("an existing loose config.json is tightened to 0600 on the next write", async () => {
  const dir = join(root, "cfg");
  const store = new ConfigStore(dir);
  await store.addShortcut({ kind: "url", target: "https://a.com", category: "G", pinned: false });
  await chmod(join(dir, "config.json"), 0o644);
  await store.addShortcut({ kind: "url", target: "https://b.com", category: "G", pinned: false });
  expect(await mode(join(dir, "config.json"))).toBe(0o600);
});

test("todos.json is 0600, its folder 0700, and a loose file tightens", async () => {
  const dir = join(root, "a", "todo");
  const store = new TodoStore(dir);
  await store.add("one");
  expect(await mode(join(dir, "todos.json"))).toBe(0o600);
  expect(await mode(dir)).toBe(0o700);
  await chmod(join(dir, "todos.json"), 0o666);
  await store.add("two");
  expect(await mode(join(dir, "todos.json"))).toBe(0o600);
});

test("history.json is 0600, its folder 0700, and a loose file tightens", async () => {
  const dir = join(root, "a", "hist");
  const store = new HistoryStore(dir);
  await store.record("url", "https://a.com/", 1);
  expect(await mode(join(dir, "history.json"))).toBe(0o600);
  expect(await mode(dir)).toBe(0o700);
  await chmod(join(dir, "history.json"), 0o644);
  await store.record("url", "https://a.com/", 2);
  expect(await mode(join(dir, "history.json"))).toBe(0o600);
});

test("the ai-token folder is 0700 and a loose token file tightens", async () => {
  const dir = join(root, "a", "ai");
  const store = new AiTokenStore(dir);
  await store.set("one");
  expect(await mode(dir)).toBe(0o700);
  await chmod(join(dir, "ai-token"), 0o644);
  await store.set("two");
  expect(await mode(join(dir, "ai-token"))).toBe(0o600);
});

async function backupFixture(bk: string) {
  const store = new ConfigStore(join(root, "cfg"));
  await store.addShortcut({ kind: "url", target: "https://a.com", category: "G", pinned: false });
  await store.patchSettings({ backupDir: bk });
  const service = new BackupService(store, { validate: validateConfigExport, debounceMs: 20 });
  return { store, service };
}

test("backup files are 0600 and a backup folder it creates is 0700", async () => {
  const bk = join(root, "cloud", "nested", "backups");
  const { service } = await backupFixture(bk);
  await service.run();
  const files = await readdir(bk);
  expect(files).toHaveLength(1);
  expect(await mode(join(bk, files[0] as string))).toBe(0o600);
  expect(await mode(bk)).toBe(0o700);
  expect(await mode(join(root, "cloud"))).toBe(0o700);
});

test("a backup error carries a short code and no path or raw fs message", async () => {
  const blocker = join(root, "blocker");
  await writeFile(blocker, "x");
  const { service } = await backupFixture(join(blocker, "secret-sub"));
  await service.run();
  const { error } = await service.status();
  expect(error).toMatch(/^backup_[a-z_]+: /);
  expect(error).not.toContain(root);
  expect(error).not.toContain("secret-sub");
  expect(error).not.toMatch(/ENOTDIR|ENOENT|EEXIST|mkdir/);
});

test("backupErrorMessage maps errno codes and hides unknown messages", () => {
  const eacces = Object.assign(new Error("EACCES: /Users/x/secret"), { code: "EACCES" });
  expect(backupErrorMessage(eacces)).toStartWith("backup_permission: ");
  expect(backupErrorMessage(new Error("/Users/x/secret blew up"))).toBe(
    "backup_failed: The backup could not be written.",
  );
});
