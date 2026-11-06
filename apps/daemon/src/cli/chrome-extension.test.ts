import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultExtensionDir, extensionFiles, nextSteps, writeExtension } from "./chrome-extension";
import { UsageError } from "./options";

let tmp: string;
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "portyx-ext-"));
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

test("file contents", () => {
  const f = extensionFiles(5096, "1.2.3");
  const m = JSON.parse(f["manifest.json"] as string);
  expect(m.manifest_version).toBe(3);
  expect(m.name).toBe("portyx new tab");
  expect(m.version).toBe("1.2.3");
  expect(m.chrome_url_overrides).toEqual({ newtab: "newtab.html" });
  expect(m.permissions).toEqual([]);
  expect(f["newtab.js"]).toBe('location.replace("http://localhost:5096/");\n');
  const html = f["newtab.html"] as string;
  expect(html).toContain("<title>portyx</title>");
  expect(html).toContain('http-equiv="refresh"');
  expect(html).toContain("http://localhost:5096/");
  expect(html).toContain("background: #0b0b0f");
  expect(html).not.toMatch(/<script>/);
  expect(JSON.parse(extensionFiles(1, "dev")["manifest.json"] as string).version).toBe("1.0.0");
});

test("port: --port, else DAEMON_PORT, else 5050", async () => {
  const port = async (args: string[], env: Record<string, string>) => {
    const out = join(tmp, `o${Math.random()}`);
    await writeExtension([...args, "--out", out], env, "1.0.0");
    return (await readFile(join(out, "newtab.js"), "utf8")).match(/:(\d+)\//)?.[1];
  };
  expect(await port(["--port", "6000"], { DAEMON_PORT: "7000" })).toBe("6000");
  expect(await port([], { DAEMON_PORT: "7000" })).toBe("7000");
  expect(await port([], {})).toBe("5050");
});

test("default folder is under the rice folder", () => {
  expect(defaultExtensionDir({ PORTYX_RICE_DIR: "/r" }, "/h")).toBe("/r/chrome-new-tab");
  expect(defaultExtensionDir({}, "/h")).toBe("/h/.config/portyx/chrome-new-tab");
});

test("creates a missing folder and replaces a portyx folder", async () => {
  const out = join(tmp, "a", "b");
  await writeExtension(["--out", out], {}, "1.0.0");
  expect((await readdir(out)).sort()).toEqual(["manifest.json", "newtab.html", "newtab.js"]);
  const r = await writeExtension(["--out", out, "--port", "5099"], {}, "1.0.0");
  expect(await readFile(join(out, "newtab.js"), "utf8")).toContain("5099");
  expect(nextSteps(r)).toContain("Load unpacked");
});

test("refuses a folder that is not a portyx extension", async () => {
  const other = join(tmp, "other");
  await mkdir(other);
  await writeFile(join(other, "notes.txt"), "keep");
  await expect(writeExtension(["--out", other], {}, "1.0.0")).rejects.toBeInstanceOf(UsageError);
  expect(await readdir(other)).toEqual(["notes.txt"]);
  await writeFile(join(other, "manifest.json"), JSON.stringify({ name: "other" }));
  await expect(writeExtension(["--out", other], {}, "1.0.0")).rejects.toBeInstanceOf(UsageError);
  await writeFile(join(other, "manifest.json"), "not json");
  await expect(writeExtension(["--out", other], {}, "1.0.0")).rejects.toBeInstanceOf(UsageError);
});

test("never follows a symlink", async () => {
  const real = join(tmp, "real");
  await mkdir(real);
  const link = join(tmp, "link");
  await symlink(real, link);
  await expect(writeExtension(["--out", link], {}, "1.0.0")).rejects.toBeInstanceOf(UsageError);
  expect(await readdir(real)).toEqual([]);
  // a symlinked file inside a portyx folder is refused too
  const out = join(tmp, "ext");
  await writeExtension(["--out", out], {}, "1.0.0");
  const victim = join(tmp, "victim");
  await writeFile(victim, "safe");
  await rm(join(out, "newtab.js"));
  await symlink(victim, join(out, "newtab.js"));
  await expect(writeExtension(["--out", out], {}, "1.0.0")).rejects.toBeInstanceOf(UsageError);
  expect(await readFile(victim, "utf8")).toBe("safe");
});
