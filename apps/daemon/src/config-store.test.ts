import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigStore, defaultConfig } from "./config-store";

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
  config.settings.location = { lat: 1, lon: 2, label: "Nowhere" };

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
