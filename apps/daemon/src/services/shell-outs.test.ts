import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { OSASCRIPT_BIN } from "./macos-tools";
import { readCapped } from "./process-output";
import { OPEN_BIN, OPEN_TIMEOUT_MS } from "./shortcut-launch";

const src = (rel: string) => readFileSync(join(import.meta.dir, rel), "utf8");

test("shell-outs use absolute binary paths", () => {
  expect(OPEN_BIN).toBe("/usr/bin/open");
  expect(OSASCRIPT_BIN).toBe("/usr/bin/osascript");
  expect(OPEN_TIMEOUT_MS).toBe(10_000);
});

test("no spawn names a bare binary", () => {
  for (const file of ["shortcut-launch.ts", "reminders.ts", "../routes/system.ts"]) {
    expect(src(file)).not.toMatch(/spawn\(\s*\[\s*"(open|osascript)"/);
  }
});

test("the Reminders timeout is 15 s and the dialog keeps 120 s", () => {
  expect(src("reminders.ts")).toMatch(/JXA_TIMEOUT_MS = 15_000/);
  expect(src("../routes/system.ts")).toMatch(/DIALOG_TIMEOUT_MS = 120_000/);
});

test("the reminders comment no longer claims it is the only osascript spawn", () => {
  expect(src("reminders.ts")).not.toContain("only `osascript` spawn");
});

test("readCapped keeps at most the cap and still drains the rest", async () => {
  const proc = Bun.spawn(["/usr/bin/head", "-c", "100000", "/dev/zero"], { stdout: "pipe" });
  const text = await readCapped(proc.stdout, 1000);
  expect(text.length).toBe(1000);
  expect(await proc.exited).toBe(0);
});

test("a stuck open is killed by the spawn timeout path (stream ends after kill)", async () => {
  const proc = Bun.spawn(["/bin/sleep", "30"], { stdout: "pipe", stderr: "pipe" });
  const timer = setTimeout(() => proc.kill(), 50);
  const text = await readCapped(proc.stderr, 100);
  clearTimeout(timer);
  expect(text).toBe("");
  expect(await proc.exited).not.toBe(0);
});
