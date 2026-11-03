import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_BACKGROUND, DEFAULT_TAB_PRIORITY } from "@shared";
import { ConfigStore, ConfigTooLargeError, defaultConfig } from "./config-store";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-config-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("read() returns defaults when no file exists", async () => {
  const store = new ConfigStore(dir);
  const config = await store.read();
  expect(config).toEqual(defaultConfig());
});

test("write() then read() round-trips through disk", async () => {
  const config = defaultConfig();
  config.settings.theme = "light";
  config.settings.location = { lat: 1, lon: 2, label: "Nowhere", auto: false };

  await new ConfigStore(dir).write(config);

  // A fresh store reads from disk (no shared in-memory cache).
  const reread = await new ConfigStore(dir).read();
  expect(reread).toEqual(config);

  // The on-disk file is pretty-printed JSON, trailing newline.
  const raw = await readFile(join(dir, "config.json"), "utf8");
  expect(raw.endsWith("\n")).toBe(true);
  expect(JSON.parse(raw)).toEqual(config);
});

test("patchSettings() merges nested objects field-by-field", async () => {
  const store = new ConfigStore(dir);
  const next = await store.patchSettings({
    theme: "light",
    location: { label: "Berlin" },
  });

  expect(next.settings.theme).toBe("light");
  expect(next.settings.location.label).toBe("Berlin");
  // Untouched location fields keep their defaults.
  expect(next.settings.location.lat).toBe(defaultConfig().settings.location.lat);
  // Untouched sub-objects are unchanged.
  expect(next.settings.intervals).toEqual(defaultConfig().settings.intervals);
});

test("read() heals a partial / older-schema file by layering defaults", async () => {
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({ settings: { theme: "light" } }),
    "utf8",
  );

  const config = await new ConfigStore(dir).read();
  expect(config.settings.theme).toBe("light");
  expect(config.settings.intervals).toEqual(defaultConfig().settings.intervals);
  expect(config.services).toEqual([]);
});

test("read() falls back to defaults on corrupt JSON", async () => {
  await writeFile(join(dir, "config.json"), "{ not json", "utf8");
  const config = await new ConfigStore(dir).read();
  expect(config).toEqual(defaultConfig());
});

test("upsertService adds a pin with a generated id, keyed uniquely by port", async () => {
  const store = new ConfigStore(dir);
  await store.upsertService({ port: 3000, name: "Dev" });
  const config = await store.upsertService({ port: 8080 });

  expect(config.services).toHaveLength(2);
  const dev = config.services.find((s) => s.port === 3000);
  expect(dev).toMatchObject({ port: 3000, name: "Dev", autoDiscovered: false });
  expect(typeof dev?.id).toBe("string");
  expect(dev?.id).not.toBe(config.services.find((s) => s.port === 8080)?.id);
});

test("upsertService preserves an existing name when re-pinned without one", async () => {
  const store = new ConfigStore(dir);
  await store.upsertService({ port: 3000, name: "Dev" });
  const config = await store.upsertService({ port: 3000 });

  expect(config.services).toHaveLength(1);
  expect(config.services[0].name).toBe("Dev");
});

test("patchService sets and clears name/group overrides, and 404-signals an unknown port", async () => {
  const store = new ConfigStore(dir);
  await store.upsertService({ port: 3000, name: "Dev" });

  const renamed = await store.patchService(3000, { name: "Renamed" });
  expect(renamed?.services[0].name).toBe("Renamed");

  const grouped = await store.patchService(3000, { group: "Portyx" });
  expect(grouped?.services[0].group).toBe("Portyx");

  const cleared = await store.patchService(3000, { name: null, group: null });
  expect(cleared?.services[0].name).toBeUndefined();
  expect(cleared?.services[0].group).toBeUndefined();

  expect(await store.patchService(9999, { name: "x" })).toBeNull();
});

test("removeService drops the pin and is a no-op for an unknown port", async () => {
  const store = new ConfigStore(dir);
  await store.upsertService({ port: 3000 });

  expect((await store.removeService(3000)).services).toHaveLength(0);
  expect((await store.removeService(3000)).services).toHaveLength(0);
});

test("read() drops malformed services/shortcuts entries but keeps the good ones", async () => {
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({
      services: [
        { id: "a", port: 3000, autoDiscovered: false }, // good
        null, // malformed
        { port: 5432, autoDiscovered: false }, // missing id
        { id: "b", port: "8080", autoDiscovered: false }, // wrong-typed port
      ],
      shortcuts: [
        { id: "s1", kind: "url", target: "https://x.test", category: "Dev", pinned: false }, // good
        { id: "s2", kind: "ftp", target: "x", category: "Dev", pinned: false }, // bad kind
        { id: "s3", target: "y", category: "Dev", pinned: false }, // missing kind
        "nope", // not an object
      ],
    }),
    "utf8",
  );

  const config = await new ConfigStore(dir).read();
  expect(config.services).toEqual([{ id: "a", port: 3000, autoDiscovered: false }]);
  expect(config.shortcuts).toEqual([
    { id: "s1", kind: "url", target: "https://x.test", category: "Dev", pinned: false },
  ]);
});

test("concurrent mutations all land (writes are serialized)", async () => {
  const store = new ConfigStore(dir);
  // Fire a service pin, a shortcut add, and a settings patch concurrently. Without
  // serialization these read-modify-write the shared cache and last-writer-wins.
  await Promise.all([
    store.upsertService({ port: 3000 }),
    store.upsertService({ port: 4000 }),
    store.addShortcut({ kind: "url", target: "https://x.test", category: "Dev", pinned: false }),
    store.patchSettings({ theme: "light" }),
  ]);

  const config = await new ConfigStore(dir).read();
  expect(config.services.map((s) => s.port).sort((a, b) => a - b)).toEqual([3000, 4000]);
  expect(config.shortcuts).toHaveLength(1);
  expect(config.settings.theme).toBe("light");
});

test("an old-shape config.json (no backup/UI settings) loads, gains the defaults and keeps user data", async () => {
  const old = {
    services: [{ id: "s1", port: 3000, autoDiscovered: false, name: "web" }],
    shortcuts: [
      { id: "k1", kind: "url", target: "https://example.com", category: "G", pinned: true },
    ],
    settings: { theme: "light", displayName: "Luke", wallpaper: "a.jpg", overlayOpacity: 1.5 },
  };
  await writeFile(join(dir, "config.json"), JSON.stringify(old), "utf8");

  const config = await new ConfigStore(dir).read();
  expect(config.settings.showShortcutLabels).toBe(true);
  expect(config.settings.showClockSweep).toBe(true);
  expect(config.settings.accentColor).toBeNull();
  expect(config.settings.backupDir).toBeNull();
  expect(config.settings.theme).toBe("light");
  expect(config.settings.displayName).toBe("Luke");
  expect(config.settings.wallpaper).toBe("a.jpg");
  expect(config.settings.overlayOpacity).toBe(1.5);
  expect(config.services).toEqual(old.services);
  expect(config.shortcuts).toEqual(old.shortcuts as typeof config.shortcuts);
});

test("a saved non-default value of each new setting survives a reload", async () => {
  const store = new ConfigStore(dir);
  await store.patchSettings({
    showShortcutLabels: false,
    showClockSweep: false,
    accentColor: { accent: "#f00", fg: "#fff" },
    backupDir: "/tmp/portyx-bk",
  });
  const s = (await new ConfigStore(dir).read()).settings;
  expect(s.showShortcutLabels).toBe(false);
  expect(s.showClockSweep).toBe(false);
  expect(s.accentColor).toEqual({ accent: "#f00", fg: "#fff" });
  expect(s.backupDir).toBe("/tmp/portyx-bk");
});

test("searchHistory defaults to true, and an old config without it gains it", async () => {
  expect(defaultConfig().settings.searchHistory).toBe(true);
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({ services: [], shortcuts: [], settings: { theme: "light" } }),
  );
  const config = await new ConfigStore(dir).read();
  expect(config.settings.theme).toBe("light");
  expect(config.settings.searchHistory).toBe(true);
});

test("tabPriority defaults to the shared default, and a missing or non-array stored value falls back", async () => {
  expect(defaultConfig().settings.tabPriority).toEqual([...DEFAULT_TAB_PRIORITY]);
  for (const stored of [undefined, null, "search", { a: 1 }]) {
    await writeFile(
      join(dir, "config.json"),
      JSON.stringify({ services: [], shortcuts: [], settings: { tabPriority: stored } }),
    );
    expect((await new ConfigStore(dir).read()).settings.tabPriority).toEqual([
      ...DEFAULT_TAB_PRIORITY,
    ]);
  }
});

test("a stored tabPriority with unknown or repeated targets keeps its known ones in order", async () => {
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({
      services: [],
      shortcuts: [],
      settings: { tabPriority: ["todos", "weather", "search", "todos", 7] },
    }),
  );
  expect((await new ConfigStore(dir).read()).settings.tabPriority).toEqual(["todos", "search"]);
});

test("a stored tabPriority survives a reload, and patchSettings saves it", async () => {
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({ services: [], shortcuts: [], settings: { tabPriority: ["controls"] } }),
  );
  expect((await new ConfigStore(dir).read()).settings.tabPriority).toEqual(["controls"]);
  const store = new ConfigStore(dir);
  await store.patchSettings({ tabPriority: [] });
  expect((await new ConfigStore(dir).read()).settings.tabPriority).toEqual([]);
});

test("a stored searchHistory:false survives a reload, and patchSettings notifies listeners", async () => {
  const store = new ConfigStore(dir);
  const seen: boolean[][] = [];
  store.onSettingsChange((prev, next) => {
    seen.push([prev.searchHistory, next.searchHistory]);
  });
  await store.patchSettings({ searchHistory: false });
  expect(seen).toEqual([[true, false]]);
  expect((await new ConfigStore(dir).read()).settings.searchHistory).toBe(false);
});

test("replaceWith (import / restore) notifies settings listeners", async () => {
  const store = new ConfigStore(dir);
  const seen: boolean[][] = [];
  store.onSettingsChange((prev, next) => {
    seen.push([prev.searchHistory, next.searchHistory]);
  });
  await store.replaceWith((current) => ({
    ...current,
    settings: { ...current.settings, searchHistory: false },
  }));
  expect(seen).toEqual([[true, false]]);
});

test("a throwing settings listener never fails the write and later listeners still run", async () => {
  const store = new ConfigStore(dir);
  const seen: boolean[] = [];
  store.onSettingsChange(() => {
    throw new Error("boom");
  });
  store.onSettingsChange(async () => {
    await Promise.reject(new Error("async boom"));
  });
  store.onSettingsChange((_prev, next) => {
    seen.push(next.searchHistory);
  });
  const errors = spyOn(console, "error").mockImplementation(() => {});
  try {
    const patched = await store.patchSettings({ searchHistory: false });
    expect(patched.settings.searchHistory).toBe(false);
    const replaced = await store.replaceWith((current) => ({
      ...current,
      settings: { ...current.settings, searchHistory: true },
    }));
    expect(replaced?.settings.searchHistory).toBe(true);
    expect(seen).toEqual([false, true]);
    expect((await new ConfigStore(dir).read()).settings.searchHistory).toBe(true);
  } finally {
    errors.mockRestore();
  }
});

test("migration: an old config with a wallpaper keeps its look as mode image", async () => {
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({ settings: { wallpaper: "old.jpg" } }),
    "utf8",
  );
  const { settings } = await new ConfigStore(dir).read();
  expect(settings.background).toEqual({ ...DEFAULT_BACKGROUND, mode: "image" });
  expect(settings.wallpaper).toBe("old.jpg");
  expect(settings.wallpapersDir).toBeNull();
});

test("migration: an old config without a wallpaper gets the default background", async () => {
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({ settings: { wallpaper: null } }),
    "utf8",
  );
  const { settings } = await new ConfigStore(dir).read();
  expect(settings.background).toEqual(DEFAULT_BACKGROUND);
});

test("a partial background fills the missing sub-fields from defaults", async () => {
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({ settings: { background: { color: "#112233" } } }),
    "utf8",
  );
  const { settings } = await new ConfigStore(dir).read();
  expect(settings.background).toEqual({ ...DEFAULT_BACKGROUND, color: "#112233" });
});

test("patchSettings merges background field-by-field and sets wallpapersDir", async () => {
  const store = new ConfigStore(dir);
  await store.patchSettings({ background: { mode: "color" }, wallpapersDir: "/tmp/x" });
  const { settings } = await store.patchSettings({ background: { color: "#ffffff" } });
  expect(settings.background).toEqual({
    ...DEFAULT_BACKGROUND,
    lightGradient: "mist",
    mode: "color",
    color: "#ffffff",
  });
  expect(settings.wallpapersDir).toBe("/tmp/x");
});

test("read() replaces an invalid persisted background field with its default", async () => {
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({
      settings: { background: { mode: "color", gradient: "nope", color: "red", junk: 1 } },
    }),
    "utf8",
  );
  const { settings } = await new ConfigStore(dir).read();
  expect(settings.background).toEqual({ ...DEFAULT_BACKGROUND, mode: "color" });
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({ settings: { background: 5 } }),
    "utf8",
  );
  expect((await new ConfigStore(dir).read()).settings.background).toEqual(DEFAULT_BACKGROUND);
});

test("an existing location without auto stays manual; a fresh config does not auto-detect", async () => {
  // Fresh: no file on disk → defaults → auto-detect is opt-in (off).
  expect((await new ConfigStore(dir).read()).settings.location.auto).toBe(false);
  // Existing config written before the auto flag existed: must not gain auto-detect.
  const legacy = defaultConfig();
  const { auto: _omit, ...manual } = legacy.settings.location;
  legacy.settings.location = { ...manual, lat: 50.08, lon: 14.42, label: "Prague" };
  await new ConfigStore(dir).write(legacy);
  const reread = await new ConfigStore(dir).read();
  expect(reread.settings.location.auto).toBe(false);
  expect(reread.settings.location.label).toBe("Prague");
});

test("write() refuses a document above 1 MiB and leaves disk and cache unchanged", async () => {
  const store = new ConfigStore(dir);
  const small = defaultConfig();
  small.settings.displayName = "small";
  await store.write(small);
  const before = await readFile(join(dir, "config.json"), "utf8");

  const big = defaultConfig();
  big.shortcuts = Array.from({ length: 400 }, (_, i) => ({
    id: `s${i}`,
    kind: "url" as const,
    target: `https://x.test/${"a".repeat(3000)}`,
    category: "G",
    pinned: false,
  }));
  await expect(store.write(big)).rejects.toBeInstanceOf(ConfigTooLargeError);

  expect(await readFile(join(dir, "config.json"), "utf8")).toBe(before);
  expect((await store.read()).settings.displayName).toBe("small");
  expect((await readdir(dir)).filter((n) => n.includes(".rejected-"))).toEqual([]);
});
