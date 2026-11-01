import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { registerBuild } from "@daemon/build-info";
import { main, USAGE, versionLine } from "./index";

let out: string[];
let err: string[];
let logSpy: ReturnType<typeof spyOn>;
let errorSpy: ReturnType<typeof spyOn>;

beforeEach(() => {
  out = [];
  err = [];
  logSpy = spyOn(console, "log").mockImplementation((line: unknown) => void out.push(String(line)));
  errorSpy = spyOn(console, "error").mockImplementation(
    (line: unknown) => void err.push(String(line)),
  );
});

afterEach(() => {
  logSpy.mockRestore();
  errorSpy.mockRestore();
  registerBuild(null);
});

test("version prints the registered version and commit", async () => {
  registerBuild({ version: "1.2.3", commit: "abc1234", spa: null });
  expect(await main(["version"])).toBe(0);
  expect(out).toEqual(["portyx 1.2.3 (abc1234)"]);
  expect(await main(["--version"])).toBe(0);
});

test("a source run reports version dev", () => {
  expect(versionLine()).toBe("portyx dev");
});

test("help prints the usage", async () => {
  expect(await main(["help"])).toBe(0);
  expect(out).toEqual([USAGE]);
});

test("an unknown command or a bad option is a usage error with exit code 2", async () => {
  expect(await main(["frobnicate"])).toBe(2);
  expect(err[0]).toContain('unknown command "frobnicate"');
  expect(await main(["serve", "--port", "nope"])).toBe(2);
  expect(await main(["--port", "99999"])).toBe(2);
  expect(await main(["serve", "--prot", "6000"])).toBe(2);
  expect(err.at(-1)).toContain('unknown option "--prot"');
  expect(await main(["version", "--yes"])).toBe(2);
});
