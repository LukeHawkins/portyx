import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import { ConfigStore, EventBus, isNewer, parseVersion, UpdateCheck } from "@daemon/services";

let dir: string;
let store: ConfigStore;
let calls: Array<{ url: string; headers: Record<string, string> }>;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-update-"));
  store = new ConfigStore(dir);
  calls = [];
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const release = (tag: string, url = `https://github.com/LukeHawkins/portyx/releases/tag/${tag}`) =>
  JSON.stringify({ tag_name: tag, html_url: url });

function fakeFetch(body: () => Response | Promise<Response>): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), headers: init?.headers as Record<string, string> });
    return body();
  }) as unknown as typeof fetch;
}

function make(fetchFn: typeof fetch, version = "0.1.0", envOff = false) {
  return new UpdateCheck(store, { fetchFn, version, envOff: () => envOff, firstDelayMs: 5 });
}

test("parseVersion and isNewer compare plain semver and ignore anything else", () => {
  expect(parseVersion("v0.1.1")).toEqual([0, 1, 1]);
  expect(parseVersion("1.2.3-rc.1")).toBeNull();
  expect(isNewer("0.1.1", "0.1.0")).toBe(true);
  expect(isNewer("0.10.0", "0.9.9")).toBe(true);
  expect(isNewer("0.1.0", "0.1.0")).toBe(false);
  expect(isNewer("0.0.9", "0.1.0")).toBe(false);
  expect(isNewer("0.1.1", "dev")).toBe(false);
});

test("a newer release sets the state, and the request carries the agreed headers", async () => {
  const service = make(fakeFetch(() => new Response(release("v0.1.1"))));
  expect(service.state).toEqual({
    current: "0.1.0",
    latest: null,
    available: false,
    url: null,
    checkedAt: null,
  });
  const state = await service.check();
  expect(state.latest).toBe("0.1.1");
  expect(state.available).toBe(true);
  expect(state.url).toBe("https://github.com/LukeHawkins/portyx/releases/tag/v0.1.1");
  expect(state.checkedAt).not.toBeNull();
  expect(calls).toHaveLength(1);
  expect(calls[0]?.url).toBe("https://api.github.com/repos/LukeHawkins/portyx/releases/latest");
  expect(calls[0]?.headers["User-Agent"]).toBe("portyx/0.1.0");
  expect(calls[0]?.headers.Accept).toBe("application/vnd.github+json");
});

test("the same version is not available", async () => {
  const service = make(fakeFetch(() => new Response(release("v0.1.0"))));
  expect((await service.check()).available).toBe(false);
});

test("an error or a bad answer keeps the last good result", async () => {
  let mode: "ok" | "limit" | "throw" | "junk" = "ok";
  const service = make(
    fakeFetch(() => {
      if (mode === "throw") throw new Error("offline");
      if (mode === "limit") return new Response("no", { status: 403 });
      if (mode === "junk") return new Response(release("v9.9.9", "https://evil.example/x"));
      return new Response(release("v0.2.0"));
    }),
  );
  await service.check();
  for (const next of ["limit", "throw", "junk"] as const) {
    mode = next;
    const state = await service.check();
    expect(state.latest).toBe("0.2.0");
  }
});

test("no request when the setting is false, the env is off, or the version is dev", async () => {
  await store.patchSettings({ updateCheck: false });
  const off = make(fakeFetch(() => new Response(release("v0.1.1"))));
  await off.check();
  const env = make(
    fakeFetch(() => new Response(release("v0.1.1"))),
    "0.1.0",
    true,
  );
  await env.check();
  const dev = make(
    fakeFetch(() => new Response(release("v0.1.1"))),
    "dev",
  );
  await dev.check();
  expect(calls).toHaveLength(0);
});

test("start schedules an unref'd first check, and switching off stops it", async () => {
  const service = make(fakeFetch(() => new Response(release("v0.1.1"))));
  service.start();
  expect(calls).toHaveLength(0);
  await Bun.sleep(40);
  expect(calls).toHaveLength(1);
  service.stop();
});

test("switching the setting off before the first check cancels it", async () => {
  const service = new UpdateCheck(store, {
    fetchFn: fakeFetch(() => new Response(release("v0.1.1"))),
    version: "0.1.0",
    envOff: () => false,
    firstDelayMs: 30,
  });
  service.start();
  await store.patchSettings({ updateCheck: false });
  await Bun.sleep(80);
  expect(calls).toHaveLength(0);
  service.stop();
});

test("GET /api/update answers from memory, and the setting fields validate", async () => {
  const service = make(fakeFetch(() => new Response(release("v0.1.1"))));
  const app = createApp(store, new EventBus(), { updateCheck: service });
  const before = await app.request("/api/update");
  expect(((await before.json()) as { latest: unknown }).latest).toBeNull();
  expect(calls).toHaveLength(0);
  await service.check();
  const after = (await (await app.request("/api/update")).json()) as { available: boolean };
  expect(after.available).toBe(true);

  const patch = (body: unknown) =>
    app.request("/api/config", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const ok = await patch({ updateCheck: false, dismissedUpdate: "0.1.1" });
  expect(ok.status).toBe(200);
  const settings = ((await ok.json()) as { settings: Record<string, unknown> }).settings;
  expect(settings.updateCheck).toBe(false);
  expect(settings.dismissedUpdate).toBe("0.1.1");
  expect((await patch({ updateCheck: "no" })).status).toBe(400);
  expect((await patch({ dismissedUpdate: "<script>" })).status).toBe(400);
});
