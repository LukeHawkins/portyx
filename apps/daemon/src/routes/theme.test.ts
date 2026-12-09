import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { constants } from "node:fs";
import * as fsPromises from "node:fs/promises";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import { ConfigStore, EventBus, ThemeService } from "@daemon/services";
import { THEME_MAX_BYTES, type ThemeState } from "@shared";
import type { Hono } from "hono";
import type { SpawnFn } from "./system";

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

async function waitFor(check: () => boolean, ms = 20000): Promise<void> {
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

/** Write a file the way an editor does: a temp file, then a rename, so no half-written read. */
async function writeAtomic(path: string, text: string): Promise<void> {
  const tmp = `${path}.${Math.random().toString(36).slice(2)}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, path);
}

test("a change publishes a theme event (rename replace, delete, folder created later)", async () => {
  const events: ThemeState[] = [];
  bus.subscribe((e) => {
    if (e.type === "theme") events.push(e.data);
  });
  theme.start();
  await theme.state();

  // The watcher sits on the nearest existing ancestor until the folder appears, then moves into
  // the folder. On macOS an OS watch starts asynchronously, so a change made right after a watch
  // starts can be lost (seen on a slow runner). That is a start-up race of the OS, not of the
  // daemon, which starts its watch long before the folder appears. So repeat the change, a few
  // times, until the watch is live. A watcher that never works still fails: no event ever arrives.
  // Each try starts clean: wait out the 20 ms debounce, drop the events, then change. A slow
  // macOS file event from an earlier try can still arrive late, so the step after the first
  // also checks that the state it compares against is a real version. The budget
  // (4 x 2.1 s, 3 x 1.6 s, 5 s) fits inside the 30 s test timeout, so a real failure shows as a
  // failed expect.
  async function untilSeen(
    tries: number,
    waitMs: number,
    act: (attempt: number) => Promise<void>,
    check: () => boolean,
  ): Promise<boolean> {
    for (let attempt = 0; attempt < tries; attempt++) {
      await Bun.sleep(100);
      events.length = 0;
      await act(attempt);
      try {
        await waitFor(check, waitMs);
        return true;
      } catch {
        // The event was lost: try again.
      }
    }
    return false;
  }

  // The folder does not exist yet: it appears later with the file inside. Wait for a
  // state, not an event count: load can add or merge events.
  expect(
    await untilSeen(
      4,
      2000,
      async () => {
        await rm(join(root, "rice"), { recursive: true, force: true });
        await mkdir(rice, { recursive: true });
        await writeAtomic(join(rice, "theme.css"), "a{}");
      },
      () => events.at(-1)?.exists === true,
    ),
  ).toBe(true);
  const first = (await state()).version;
  // A late event during a retry could leave the state empty: then the next check would pass on
  // any later file event.
  expect(first).toMatch(/^[0-9a-f]{16}$/);

  // An editor replaces the file by rename. Each try writes new content, so a retry is a real change.
  expect(
    await untilSeen(
      3,
      1500,
      (attempt) => writeAtomic(join(rice, "theme.css"), `b${attempt}{}`),
      () => events.at(-1)?.exists === true && events.at(-1)?.version !== first,
    ),
  ).toBe(true);

  // Deleted.
  await rm(join(rice, "theme.css"));
  await waitFor(() => events.at(-1)?.exists === false, 5000);
  expect(events.at(-1)).toMatchObject({ exists: false, version: null, error: null });
  expect((await state()).exists).toBe(false);
});

test("a symlinked theme.css updates live when its target changes", async () => {
  const dotfiles = join(root, "dotfiles");
  await mkdir(rice, { recursive: true });
  await mkdir(dotfiles, { recursive: true });
  await writeFile(join(dotfiles, "theme.css"), "a{}");
  await symlink(join(dotfiles, "theme.css"), join(rice, "theme.css"));
  const events: ThemeState[] = [];
  bus.subscribe((e) => {
    if (e.type === "theme") events.push(e.data);
  });
  theme.start();
  const before = await theme.state();
  expect(before.exists).toBe(true);

  // Change the TARGET (not the link): the rice folder sees nothing.
  await writeAtomic(join(dotfiles, "theme.css"), "b{}");
  await waitFor(
    () => events.at(-1)?.version !== undefined && events.at(-1)?.version !== before.version,
  );
  expect(await (await app.request("/api/theme.css")).text()).toBe("b{}");
});

test("a FIFO named theme.css is refused without blocking", async () => {
  await mkdir(rice, { recursive: true });
  const proc = Bun.spawnSync(["mkfifo", join(rice, "theme.css")]);
  expect(proc.exitCode).toBe(0);
  const s = await Promise.race([state(), Bun.sleep(2000).then(() => "blocked" as const)]);
  expect(s).not.toBe("blocked");
  expect((s as ThemeState).error).toContain("regular file");
});

test("the file is opened non-blocking and checked on the open handle", async () => {
  await mkdir(rice, { recursive: true });
  await writeFile(join(rice, "theme.css"), "a{}");
  const open = spyOn(fsPromises, "open");
  try {
    await state();
    const flags = open.mock.calls.find((c) => String(c[0]).endsWith("theme.css"))?.[1];
    expect(typeof flags).toBe("number");
    expect((flags as number) & constants.O_NONBLOCK).toBe(constants.O_NONBLOCK);
  } finally {
    open.mockRestore();
  }
});

test("a slow older reload cannot overwrite the state of a newer one", async () => {
  await mkdir(rice, { recursive: true });
  await writeAtomic(join(rice, "theme.css"), "old{}");
  await theme.state();
  const realOpen = fsPromises.open;
  let slow = true;
  const open = spyOn(fsPromises, "open").mockImplementation((async (
    ...args: Parameters<typeof realOpen>
  ) => {
    const handle = await realOpen(...args);
    if (slow) {
      slow = false;
      await Bun.sleep(100); // holds the descriptor of the old inode
    }
    return handle;
  }) as typeof realOpen);
  try {
    const older = theme.reload();
    await Bun.sleep(20);
    await writeAtomic(join(rice, "theme.css"), "new{}");
    const newer = theme.reload();
    await Promise.all([older, newer]);
  } finally {
    open.mockRestore();
  }
  expect((await theme.css()).css).toBe("new{}");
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

function revealApp(spawn: SpawnFn): Hono {
  return createApp(new ConfigStore(join(root, "config")), bus, { theme, spawn });
}
const revealPost = (a: Hono) =>
  a.request("/api/theme/reveal", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });

test("reveal creates a missing folder and opens it with /usr/bin/open, no shell", async () => {
  const calls: string[][] = [];
  const a = revealApp(async (cmd) => {
    calls.push(cmd);
    return { code: 0, stdout: "", stderr: "" };
  });
  const res = await revealPost(a);
  expect(res.status).toBe(204);
  expect(calls).toEqual([["/usr/bin/open", rice]]);
  expect(calls[0]?.some((p) => /sh$/.test(p))).toBe(false);
  expect(((await stat(rice)).mode & 0o777).toString(8)).toBe("700");
});

test("reveal also writes the AI guides into the folder", async () => {
  const a = revealApp(async () => ({ code: 0, stdout: "", stderr: "" }));
  expect((await revealPost(a)).status).toBe(204);
  expect((await readdir(rice)).sort()).toEqual(["AGENTS.md", "CLAUDE.md", "widgets"]);
  expect(await Bun.file(join(rice, "AGENTS.md")).text()).toContain("generated by portyx");
  expect(await Bun.file(join(rice, "widgets", "portyx.d.ts")).text()).toContain(
    "generated by portyx",
  );
});

test("reveal leaves an existing folder untouched", async () => {
  await mkdir(rice, { recursive: true, mode: 0o755 });
  await writeFile(join(rice, "theme.css"), "a{}");
  const a = revealApp(async () => ({ code: 0, stdout: "", stderr: "" }));
  expect((await revealPost(a)).status).toBe(204);
  expect(((await stat(rice)).mode & 0o777).toString(8)).toBe("755");
  // Existing files stay. The guides are added next to them.
  expect(await Bun.file(join(rice, "theme.css")).text()).toBe("a{}");
  expect((await readdir(rice)).sort()).toEqual(["AGENTS.md", "CLAUDE.md", "theme.css", "widgets"]);
});

test("reveal returns the error shape when open fails", async () => {
  const a = revealApp(async () => ({ code: 1, stdout: "", stderr: "x" }));
  const res = await revealPost(a);
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({
    error: "could not open the theme folder",
    code: "reveal_failed",
  });
});

// ---------------------------------------------------------------------------------------------
// The held incoming theme (an import or a restore)

function postTheme(path: string): Promise<Response> | Response {
  return app.request(path, { method: "POST" });
}

test("an incoming theme is not served, and ThemeState says it waits", async () => {
  await mkdir(rice, { recursive: true });
  await writeFile(join(rice, "theme.css"), "ACTIVE");
  await writeFile(join(rice, "theme.incoming.css"), "HELD");
  const s = await state();
  expect(s.incoming).toBe(true);
  expect(await (await app.request("/api/theme.css")).text()).toBe("ACTIVE");
  // Only an incoming theme and no theme.css: nothing is served.
  await rm(join(rice, "theme.css"));
  await theme.reload();
  const only = await state();
  expect(only.exists).toBe(false);
  expect(only.incoming).toBe(true);
  expect(await (await app.request("/api/theme.css")).text()).toBe("");
});

test("a new incoming theme publishes a theme event", async () => {
  await mkdir(rice, { recursive: true });
  theme.start();
  await state();
  const seen: ThemeState[] = [];
  bus.subscribe((e) => {
    if (e.type === "theme") seen.push(e.data as ThemeState);
  });
  await writeFile(join(rice, "theme.incoming.css"), "HELD");
  await waitFor(() => seen.some((s) => s.incoming === true));
});

test("accept keeps the current theme as a copy, then makes the incoming theme the theme", async () => {
  await mkdir(rice, { recursive: true });
  await writeFile(join(rice, "theme.css"), "ACTIVE");
  await writeFile(join(rice, "theme.incoming.css"), "HELD");
  const res = await postTheme("/api/theme/incoming/accept");
  expect(res.status).toBe(200);
  const after = (await res.json()) as ThemeState;
  expect(after.incoming).toBeUndefined();
  expect(after.exists).toBe(true);
  expect(await readFile(join(rice, "theme.css"), "utf8")).toBe("HELD");
  expect(await (await app.request("/api/theme.css")).text()).toBe("HELD");
  expect((await readdir(rice)).sort()).toEqual([".replaced", "theme.css"]);
  const [stamp] = await readdir(join(rice, ".replaced"));
  expect(await readFile(join(rice, ".replaced", stamp as string, "theme.css"), "utf8")).toBe(
    "ACTIVE",
  );
});

test("accept works when there is no theme.css yet, and makes no copy", async () => {
  await mkdir(rice, { recursive: true });
  await writeFile(join(rice, "theme.incoming.css"), "HELD");
  expect((await postTheme("/api/theme/incoming/accept")).status).toBe(200);
  expect(await readFile(join(rice, "theme.css"), "utf8")).toBe("HELD");
  expect(await readdir(rice)).toEqual(["theme.css"]);
});

test("accept refuses when theme.css is a link, and changes nothing", async () => {
  await mkdir(rice, { recursive: true });
  const target = join(root, "dotfiles.css");
  await writeFile(target, "DOTFILE");
  await symlink(target, join(rice, "theme.css"));
  await writeFile(join(rice, "theme.incoming.css"), "HELD");
  const res = await postTheme("/api/theme/incoming/accept");
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({
    error: "theme.css is a link, so it is not replaced",
    code: "theme_is_link",
  });
  expect(await readFile(target, "utf8")).toBe("DOTFILE");
  expect(await readFile(join(rice, "theme.incoming.css"), "utf8")).toBe("HELD");
  expect(await readdir(rice)).not.toContain(".replaced");
});

test("accept never writes the copy through a .replaced link", async () => {
  await mkdir(rice, { recursive: true });
  const outside = join(root, "outside");
  await mkdir(outside);
  await symlink(outside, join(rice, ".replaced"));
  await writeFile(join(rice, "theme.css"), "ACTIVE");
  await writeFile(join(rice, "theme.incoming.css"), "HELD");
  const res = await postTheme("/api/theme/incoming/accept");
  expect(res.status).toBe(409);
  expect(((await res.json()) as { code: string }).code).toBe("replaced_unusable");
  expect(await readdir(outside)).toEqual([]);
  expect(await readFile(join(rice, "theme.css"), "utf8")).toBe("ACTIVE");
  expect(await readFile(join(rice, "theme.incoming.css"), "utf8")).toBe("HELD");
});

test("accept and discard answer 404 when no theme is waiting", async () => {
  await mkdir(rice, { recursive: true });
  for (const path of ["/api/theme/incoming/accept", "/api/theme/incoming/discard"]) {
    const res = await postTheme(path);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "no incoming theme", code: "no_incoming_theme" });
  }
});

test("discard deletes the incoming theme and keeps the current one", async () => {
  await mkdir(rice, { recursive: true });
  await writeFile(join(rice, "theme.css"), "ACTIVE");
  await writeFile(join(rice, "theme.incoming.css"), "HELD");
  const res = await postTheme("/api/theme/incoming/discard");
  expect(res.status).toBe(200);
  expect(((await res.json()) as ThemeState).incoming).toBeUndefined();
  expect(await readdir(rice)).toEqual(["theme.css"]);
  expect(await readFile(join(rice, "theme.css"), "utf8")).toBe("ACTIVE");
  expect((await state()).incoming).toBeUndefined();
});

test("the incoming routes are writes: a cross-site request is refused", async () => {
  await mkdir(rice, { recursive: true });
  await writeFile(join(rice, "theme.incoming.css"), "HELD");
  for (const path of ["/api/theme/incoming/accept", "/api/theme/incoming/discard"]) {
    const res = await app.request(path, {
      method: "POST",
      headers: { origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);
  }
  expect(await readFile(join(rice, "theme.incoming.css"), "utf8")).toBe("HELD");
});
