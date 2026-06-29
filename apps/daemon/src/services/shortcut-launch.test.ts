import { expect, test } from "bun:test";
import { LaunchError, launchArgs } from "./shortcut-launch";

test("launchArgs dispatches a URL to `open <url>` (normalised)", () => {
  expect(launchArgs("url", "https://example.com")).toEqual(["https://example.com/"]);
  expect(launchArgs("url", "http://localhost:3000/path")).toEqual(["http://localhost:3000/path"]);
  expect(launchArgs("url", "  https://x.dev/a?b=1  ")).toEqual(["https://x.dev/a?b=1"]);
});

test("launchArgs dispatches an app to `open -a <app>` (name or path)", () => {
  expect(launchArgs("app", "Safari")).toEqual(["-a", "Safari"]);
  expect(launchArgs("app", "/Applications/Visual Studio Code.app")).toEqual([
    "-a",
    "/Applications/Visual Studio Code.app",
  ]);
});

test("launchArgs rejects non-http(s) and malformed URLs", () => {
  for (const bad of ["ftp://x", "javascript:alert(1)", "file:///etc/passwd", "not a url", ""]) {
    expect(() => launchArgs("url", bad)).toThrow(LaunchError);
  }
});

test("launchArgs rejects empty, flag-like, and control-char app targets", () => {
  expect(() => launchArgs("app", "")).toThrow(LaunchError);
  expect(() => launchArgs("app", "   ")).toThrow(LaunchError);
  expect(() => launchArgs("app", "-rf")).toThrow(/start with/);
  expect(() => launchArgs("app", "Bad\nName")).toThrow(/control/);
});
