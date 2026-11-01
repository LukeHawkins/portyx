import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AiTokenStore } from "./ai-token-store";

let dir: string;
let store: AiTokenStore;
const savedEnv = process.env.PORTYX_AI_TOKEN;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-ai-token-"));
  store = new AiTokenStore(dir);
  delete process.env.PORTYX_AI_TOKEN;
});

afterEach(async () => {
  if (savedEnv === undefined) delete process.env.PORTYX_AI_TOKEN;
  else process.env.PORTYX_AI_TOKEN = savedEnv;
  await rm(dir, { recursive: true, force: true });
});

test("set writes ai-token with mode 0600 and leaves no temp file", async () => {
  await store.set("secret-token");
  const info = await stat(join(dir, "ai-token"));
  expect(info.mode & 0o777).toBe(0o600);
  expect(await store.get()).toBe("secret-token");
  expect(readdirSync(dir)).toEqual(["ai-token"]);
});

test("an overwrite keeps mode 0600 and replaces the value", async () => {
  await store.set("one");
  await store.set("two");
  expect((await stat(join(dir, "ai-token"))).mode & 0o777).toBe(0o600);
  expect(await readFile(join(dir, "ai-token"), "utf8")).toBe("two\n");
});

test("clear deletes the file; a missing file is fine", async () => {
  await store.set("x");
  await store.clear();
  expect(existsSync(join(dir, "ai-token"))).toBe(false);
  await store.clear();
  expect(await store.get()).toBeNull();
});

test("env PORTYX_AI_TOKEN is the fallback; the file wins", async () => {
  process.env.PORTYX_AI_TOKEN = "from-env";
  expect(await store.get()).toBe("from-env");
  await store.set("from-file");
  expect(await store.get()).toBe("from-file");
});
