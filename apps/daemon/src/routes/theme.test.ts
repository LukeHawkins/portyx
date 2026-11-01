import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import { ConfigStore, EventBus, ThemeService } from "@daemon/services";
import { THEME_MAX_BYTES, type ThemeState } from "@shared";
import type { Hono } from "hono";

let root: string;
let rice: string;
let theme: ThemeService;
let app: Hono;
let bus: EventBus;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "portyx-theme-"));
  rice = join(root, "rice", "nested");
  bus = new EventBus();
  theme = new ThemeService({ dir: rice, debounceMs: 20 });
  theme.onChange((state) => bus.publish({ type: "theme", data: state }));
  app = createApp(new ConfigStore(join(root, "config")), bus, { theme });
});

afterEach(async () => {
  theme.stop();
  await rm(root, { recursive: true, force: true });
});

async function waitFor(check: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(10);
  }
}

async function state(): Promise<ThemeState> {
  return (await (await app.request("/api/theme")).json()) as ThemeState;
}

test("no folder means no theme, and the folder is not created", async () => {
  const s = await state();
  expect(s).toEqual({ path: join(rice, "theme.css"), exists: false, version: null, error: null });
  const css = await app.request("/api/theme.css");
  expect(css.status).toBe(200);
  expect(await css.text()).toBe("");
  expect(css.headers.get("content-type")).toBe("text/css; charset=utf-8");
  expect(css.headers.get("cache-control")).toBe("no-cache");
  expect(css.headers.get("etag")).toBeNull();
  expect(await Bun.file(rice).exists()).toBe(false);
});

test("a valid file is served with its version as the ETag", async () => {
  await mkdir(rice, { recursive: true });
  await writeFile(join(rice, "theme.css"), ":root { --accent: red; }");
  const s = await state();
  expect(s.exists).toBe(true);
  expect(s.error).toBeNull();
  expect(s.version).toMatch(/^[0-9a-f]{16}$/);
  const css = await app.request("/api/theme.css");
  expect(await css.text()).toBe(":root { --accent: red; }");
  expect(css.headers.get("etag")).toBe(`"${s.version}"`);
  expect(css.headers.get("x-content-type-options")).toBe("nosniff");
});

test("If-None-Match with the current ETag gives 304, a stale one gives 200", async () => {
  await mkdir(rice, { recursive: true });
  await writeFile(join(rice, "theme.css"), "a{}");
  const etag = (await app.request("/api/theme.css")).headers.get("etag") as string;
  const hit = await app.request("/api/theme.css", { headers: { "if-none-match": etag } });
  expect(hit.status).toBe(304);
  expect(await hit.text()).toBe("");
  const miss = await app.request("/api/theme.css", { headers: { "if-none-match": '"stale"' } });
  expect(miss.status).toBe(200);
});

test("a file over the size limit is refused with an error and served empty", async () => {
  await mkdir(rice, { recursive: true });
  await writeFile(join(rice, "theme.css"), "a".repeat(THEME_MAX_BYTES + 1));
  const s = await state();
  expect(s.exists).toBe(false);
  expect(s.version).toBeNull();
  expect(s.error).toContain("larger");
  expect(await (await app.request("/api/theme.css")).text()).toBe("");
});

test("a folder named theme.css is refused, not read", async () => {
  await mkdir(join(rice, "theme.css"), { recursive: true });
  const s = await state();
  expect(s.exists).toBe(false);
  expect(s.error).toContain("regular file");
});

test("a change publishes a theme event (rename replace, delete, folder created later)", async () => {
  const events: ThemeState[] = [];
  bus.subscribe((e) => {
    if (e.type === "theme") events.push(e.data);
  });
  theme.start();
  await theme.state();

  // The folder does not exist yet: it appears later with the file inside.
  await mkdir(rice, { recursive: true });
  await writeFile(join(rice, "theme.css"), "a{}");
  await waitFor(() => events.length >= 1);
  expect(events.at(-1)?.exists).toBe(true);
  const first = events.at(-1)?.version;

  // An editor replaces the file by rename.
  await writeFile(join(rice, "tmp.swp"), "b{}");
  await rename(join(rice, "tmp.swp"), join(rice, "theme.css"));
  await waitFor(() => events.length >= 2);
  expect(events.at(-1)?.version).not.toBe(first);

  // Deleted.
  await rm(join(rice, "theme.css"));
  await waitFor(() => events.length >= 3);
  expect(events.at(-1)).toMatchObject({ exists: false, version: null, error: null });
  expect((await state()).exists).toBe(false);
});

test("an unrelated file in the folder publishes nothing", async () => {
  await mkdir(rice, { recursive: true });
  const events: ThemeState[] = [];
  bus.subscribe((e) => {
    if (e.type === "theme") events.push(e.data);
  });
  theme.start();
  await theme.state();
  await writeFile(join(rice, "notes.txt"), "x");
  await Bun.sleep(150);
  expect(events).toHaveLength(0);
});

test("the SSE stream carries the theme snapshot on connect", async () => {
  await mkdir(rice, { recursive: true });
  await writeFile(join(rice, "theme.css"), "a{}");
  const res = await app.request("/api/events");
  const reader = (res.body as ReadableStream<Uint8Array>).getReader();
  let text = "";
  const decoder = new TextDecoder();
  while (!text.includes("event: theme")) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel();
  expect(text).toContain("event: theme");
});
