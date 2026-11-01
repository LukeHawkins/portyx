import { expect, test } from "bun:test";
import {
  assertKnownOptions,
  DEFAULT_PORT,
  flagValue,
  hasFlag,
  resolvePort,
  UsageError,
} from "./options";

test("the port is --port, else DAEMON_PORT, else 5050", () => {
  expect(DEFAULT_PORT).toBe(5050);
  expect(resolvePort([], {})).toBe(5050);
  expect(resolvePort([], { DAEMON_PORT: "6001" })).toBe(6001);
  expect(resolvePort(["--port", "6002"], { DAEMON_PORT: "6001" })).toBe(6002);
  expect(resolvePort(["--port=6003"], {})).toBe(6003);
  // An empty env value is treated as unset.
  expect(resolvePort([], { DAEMON_PORT: "" })).toBe(5050);
});

test("an invalid or missing port value is a usage error", () => {
  for (const args of [["--port", "0"], ["--port", "65536"], ["--port", "12ab"], ["--port"]]) {
    expect(() => resolvePort(args, {})).toThrow(UsageError);
  }
  expect(() => resolvePort([], { DAEMON_PORT: "-1" })).toThrow(UsageError);
  expect(() => flagValue(["--port", "--yes"], "port")).toThrow(UsageError);
});

test("hasFlag matches any alias", () => {
  expect(hasFlag(["-y"], "--yes", "-y")).toBe(true);
  expect(hasFlag(["--yes"], "--yes", "-y")).toBe(true);
  expect(hasFlag(["--port", "1"], "--yes", "-y")).toBe(false);
});

test("assertKnownOptions rejects unknown options and stray arguments", () => {
  const serve = { valued: ["port"] } as const;
  expect(() => assertKnownOptions(["--port", "6000"], serve)).not.toThrow();
  expect(() => assertKnownOptions(["--port=6000"], serve)).not.toThrow();
  expect(() => assertKnownOptions(["--prot", "6000"], serve)).toThrow('unknown option "--prot"');
  expect(() => assertKnownOptions(["extra"], serve)).toThrow('unexpected argument "extra"');
  expect(() => assertKnownOptions(["-y"], { flags: ["--yes", "-y"] })).not.toThrow();
  expect(() => assertKnownOptions(["--yes"], {})).toThrow(UsageError);
});
