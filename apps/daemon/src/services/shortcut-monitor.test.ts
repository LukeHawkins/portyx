import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DaemonEvent } from "@shared";
import { ConfigStore, type ShortcutInput } from "./config-store";
import { EventBus } from "./event-bus";
import type { ResolvedMeta, ShortcutIcons } from "./shortcut-icons";
import { deriveShortcutName, ShortcutMonitor } from "./shortcut-monitor";

let dir: string;
let store: ConfigStore;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-sc-mon-"));
  store = new ConfigStore(dir);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** A stub icons cache with canned per-URL metadata — no disk, no network. */
function stubIcons(meta: Record<string, ResolvedMeta>): ShortcutIcons {
  return {
    resolve: async (url: string) => meta[url] ?? {},
    // An iconUrl override is fetched and cached by the daemon; the stub maps it to a hash.
    resolveOverride: async (url: string) => meta[url]?.iconHash,
    warmBatch: async () => {},
    has: async (url: string) => url in meta,
    ensure: async (url: string) => meta[url] ?? {},
    iconFile: async () => null,
  } as unknown as ShortcutIcons;
}

async function snapshotFor(
  shortcuts: ShortcutInput[],
  meta: Record<string, ResolvedMeta> = {},
): Promise<ShortcutMonitor> {
  for (const s of shortcuts) await store.addShortcut(s);
  const monitor = new ShortcutMonitor(store, new EventBus(), stubIcons(meta));
  await monitor.refresh();
  return monitor;
}

test("deriveShortcutName uses the host (sans www) for URLs and the base name for apps", () => {
  expect(deriveShortcutName("url", "https://www.github.com/x")).toBe("github.com");
  expect(deriveShortcutName("url", "http://localhost:3000")).toBe("localhost");
  expect(deriveShortcutName("url", "not a url")).toBe("not a url");
  expect(deriveShortcutName("app", "/Applications/Visual Studio Code.app")).toBe(
    "Visual Studio Code",
  );
  expect(deriveShortcutName("app", "Safari")).toBe("Safari");
});

test("name precedence: override → fetched title → derived host", async () => {
  const monitor = await snapshotFor(
    [
      {
        kind: "url",
        target: "https://override.com",
        name: "My Name",
        category: "X",
        pinned: false,
      },
      { kind: "url", target: "https://titled.com", category: "X", pinned: false },
      { kind: "url", target: "https://bare.com", category: "X", pinned: false },
    ],
    { "https://titled.com": { title: "Fetched Title" } },
  );

  const byTarget = Object.fromEntries(monitor.shortcuts.map((s) => [s.target, s.name]));
  expect(byTarget["https://override.com"]).toBe("My Name");
  expect(byTarget["https://titled.com"]).toBe("Fetched Title");
  expect(byTarget["https://bare.com"]).toBe("bare.com");
});

test("icon precedence: override URL → daemon-cached favicon → none", async () => {
  const monitor = await snapshotFor(
    [
      {
        kind: "url",
        target: "https://o.com",
        iconUrl: "https://cdn/x.png",
        category: "X",
        pinned: false,
      },
      { kind: "url", target: "https://c.com", category: "X", pinned: false },
      { kind: "url", target: "https://n.com", category: "X", pinned: false },
      { kind: "app", target: "Safari", category: "X", pinned: false },
    ],
    { "https://c.com": { iconHash: "abc123" }, "https://cdn/x.png": { iconHash: "ovr999" } },
  );

  const byTarget = Object.fromEntries(monitor.shortcuts.map((s) => [s.target, s.iconUrl]));
  // The override wins, but is served from the daemon's icon route: never a remote URL.
  expect(byTarget["https://o.com"]).toBe("/api/shortcuts/icons/ovr999");
  expect(byTarget["https://c.com"]).toBe("/api/shortcuts/icons/abc123");
  expect(byTarget["https://n.com"]).toBeUndefined();
  expect(byTarget.Safari).toBeUndefined(); // apps never get a favicon
});

test("refresh publishes a shortcuts event only when the snapshot changes", async () => {
  await store.addShortcut({ kind: "app", target: "Safari", category: "X", pinned: false });
  const bus = new EventBus();
  const events: DaemonEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const monitor = new ShortcutMonitor(store, bus, stubIcons({}));

  await monitor.refresh();
  expect(events).toHaveLength(1);
  expect(events[0].type).toBe("shortcuts");

  // A second refresh with no change publishes nothing.
  await monitor.refresh();
  expect(events).toHaveLength(1);
});
