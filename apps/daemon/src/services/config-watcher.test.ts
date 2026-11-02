import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateLiveConfig } from "@daemon/routes/config-import-validation";
import type { DaemonEvent, PortyxConfig } from "@shared";
import { ConfigStore } from "./config-store";
import { ConfigWatcher } from "./config-watcher";
import { EventBus } from "./event-bus";

let dir: string;
let store: ConfigStore;
let bus: EventBus;
let watcher: ConfigWatcher;
let events: DaemonEvent[];
let writes: PortyxConfig[];
let errors: ReturnType<typeof spyOn>;

const file = () => join(dir, "config.json");

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-cfgwatch-"));
  store = new ConfigStore(dir);
  store.setExternalValidator(validateLiveConfig);
  bus = new EventBus();
  events = [];
  writes = [];
  bus.subscribe((e) => events.push(e));
  store.onWrite((c) => writes.push(c));
  errors = spyOn(console, "error").mockImplementation(() => {});
  watcher = new ConfigWatcher(store, bus, { debounceMs: 20 });
});

afterEach(async () => {
  watcher.stop();
  errors.mockRestore();
  await rm(dir, { recursive: true, force: true });
});

async function waitFor(check: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(10);
  }
}

const configEvents = () => events.filter((e) => e.type === "config");

/** An outside editor replaces config.json by rename. */
async function externalWrite(text: string): Promise<void> {
  await writeFile(`${file()}.edit`, text);
  await rename(`${file()}.edit`, file());
}

async function seed(): Promise<void> {
  await store.upsertService({ port: 3000, name: "seed" });
  await watcher.start();
  writes.length = 0;
}

test("a valid outside edit is read, published, and seen by observers (backup)", async () => {
  await seed();
  await externalWrite(JSON.stringify({ services: [], settings: { displayName: "Hand" } }));
  await waitFor(() => configEvents().length >= 1);
  const config = (configEvents()[0] as { data: PortyxConfig }).data;
  expect(config.settings.displayName).toBe("Hand");
  // Defaults fill the gaps, like a normal read.
  expect(config.settings.intervals.services).toBe(5_000);
  expect((await store.read()).settings.displayName).toBe("Hand");
  expect(writes).toHaveLength(1);
});

test("an invalid edit keeps the old config, leaves the file alone, and logs one line", async () => {
  await seed();
  const bad = '{ "services": [ oops';
  await externalWrite(bad);
  await waitFor(() => errors.mock.calls.length >= 1);
  await Bun.sleep(100);
  expect(configEvents()).toHaveLength(0);
  expect((await store.read()).services).toHaveLength(1);
  expect(await readFile(file(), "utf8")).toBe(bad);
  expect(errors.mock.calls).toHaveLength(1);
  expect(JSON.stringify(errors.mock.calls)).not.toContain("oops");

  // A wrong shape is refused the same way.
  await externalWrite(JSON.stringify({ services: "nope" }));
  await waitFor(() => errors.mock.calls.length >= 2);
  expect(configEvents()).toHaveLength(0);
  expect((await store.read()).services).toHaveLength(1);

  // The next valid change is still picked up.
  await externalWrite(JSON.stringify({ services: [] }));
  await waitFor(() => configEvents().length >= 1);
  expect((await store.read()).services).toHaveLength(0);
});

test("the daemon's own writes do not trigger a reload", async () => {
  await seed();
  await store.patchSettings({ displayName: "Mine" });
  await store.addShortcut({
    kind: "url",
    target: "https://example.com",
    category: "x",
    pinned: true,
  });
  await Bun.sleep(200);
  expect(configEvents()).toHaveLength(0);
  // Only the two own writes reached observers: no reload on top.
  expect(writes).toHaveLength(2);
  expect(errors.mock.calls).toHaveLength(0);
});

test("the afterReload hook runs after a valid edit only", async () => {
  let calls = 0;
  watcher = new ConfigWatcher(store, bus, {
    debounceMs: 20,
    afterReload: async () => {
      calls++;
    },
  });
  await seed();
  await externalWrite("not json");
  await Bun.sleep(100);
  expect(calls).toBe(0);
  await externalWrite(JSON.stringify({ shortcuts: [] }));
  await waitFor(() => calls === 1);
});

/** An in-place edit: truncate, then write (what `echo > file` and some tools do). */
async function inPlaceWrite(text: string): Promise<void> {
  await writeFile(file(), text);
}

test("a valid in-place edit is picked up", async () => {
  await seed();
  await inPlaceWrite(JSON.stringify({ settings: { displayName: "InPlace" } }));
  await waitFor(() => configEvents().length >= 1);
  expect((await store.read()).settings.displayName).toBe("InPlace");
});

test("valid edits right after an invalid edit are picked up, by rename and in place", async () => {
  await seed();
  await externalWrite("{ broken");
  await waitFor(() => errors.mock.calls.length >= 1);
  await externalWrite(JSON.stringify({ settings: { displayName: "Fixed" } }));
  await waitFor(() => configEvents().length >= 1);
  expect((await store.read()).settings.displayName).toBe("Fixed");
  await inPlaceWrite("{ broken again");
  await waitFor(() => errors.mock.calls.length >= 2);
  await inPlaceWrite(JSON.stringify({ settings: { displayName: "Fixed twice" } }));
  await waitFor(() => configEvents().length >= 2);
  expect((await store.read()).settings.displayName).toBe("Fixed twice");
});

test("a dangerous live edit is refused, the file is kept, and the old config stays", async () => {
  await seed();
  const bad = JSON.stringify({
    shortcuts: [
      { id: "x", kind: "url", target: "javascript:alert(1)", category: "G", pinned: false },
    ],
  });
  await externalWrite(bad);
  await waitFor(() => errors.mock.calls.length >= 1);
  await Bun.sleep(100);
  expect(configEvents()).toHaveLength(0);
  expect((await store.read()).shortcuts).toHaveLength(0);
  expect((await store.read()).services).toHaveLength(1);
  expect(await readFile(file(), "utf8")).toBe(bad);
  // A hostile gateway is refused too.
  await externalWrite(JSON.stringify({ settings: { gateway: { baseUrl: "file:///etc/passwd" } } }));
  await waitFor(() => errors.mock.calls.length >= 2);
  expect(configEvents()).toHaveLength(0);
});

test("a live edit has its intervals clamped and keeps this Mac's own gateway", async () => {
  await seed();
  await externalWrite(
    JSON.stringify({
      settings: { intervals: { services: 5 }, gateway: { baseUrl: "https://gw.example" } },
    }),
  );
  await waitFor(() => configEvents().length >= 1);
  const { settings } = await store.read();
  expect(settings.intervals.services).toBe(1_000);
  expect(settings.gateway.baseUrl).toBe("https://gw.example");
});
