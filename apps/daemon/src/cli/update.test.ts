import { expect, test } from "bun:test";
import {
  isHomebrewInstall,
  resolveBrewCommand,
  runUpdate,
  UPDATE_COMMANDS,
  type UpdateDeps,
} from "./update";

const BREW_PATH = "/opt/homebrew/Cellar/portyx/1.0.0/bin/portyx";

/** Fake deps that record what ran and what was printed. Never runs a real command. */
function fake(overrides: Partial<UpdateDeps> & { codes?: number[] } = {}) {
  const ran: string[] = [];
  const printed: string[] = [];
  const codes = [...(overrides.codes ?? [])];
  const deps: UpdateDeps = {
    execPath: BREW_PATH,
    interactive: true,
    confirm: () => true,
    run: async (command) => {
      ran.push(command.join(" "));
      return codes.shift() ?? 0;
    },
    print: (line) => printed.push(line),
    ...overrides,
  };
  return { deps, ran, printed };
}

test("the update is brew update, upgrade and a service restart", () => {
  expect(UPDATE_COMMANDS.map((command) => command.join(" "))).toEqual([
    "brew update",
    "brew upgrade portyx",
    "brew services restart portyx",
  ]);
});

test("a Homebrew install is detected by its Cellar path", () => {
  expect(isHomebrewInstall(BREW_PATH)).toBe(true);
  expect(isHomebrewInstall("/usr/local/Cellar/portyx/0.1.0/bin/portyx")).toBe(true);
  expect(isHomebrewInstall("/Users/someone/portyx/dist/portyx")).toBe(false);
});

test("interactive: prints the commands, asks, and runs them in order", async () => {
  const { deps, ran, printed } = fake();
  expect(await runUpdate(false, deps)).toBe(0);
  expect(printed[0]).toBe(
    "portyx update runs: brew update && brew upgrade portyx && brew services restart portyx",
  );
  expect(ran).toEqual(["brew update", "brew upgrade portyx", "brew services restart portyx"]);
});

test("interactive: answering no runs nothing", async () => {
  const { deps, ran } = fake({ confirm: () => false });
  expect(await runUpdate(false, deps)).toBe(0);
  expect(ran).toEqual([]);
});

test("not a terminal: runs nothing without --yes, everything with it", async () => {
  const without = fake({ interactive: false, confirm: () => true });
  expect(await runUpdate(false, without.deps)).toBe(1);
  expect(without.ran).toEqual([]);

  const asked: string[] = [];
  const withYes = fake({
    interactive: false,
    confirm: (question) => {
      asked.push(question);
      return false;
    },
  });
  expect(await runUpdate(true, withYes.deps)).toBe(0);
  expect(withYes.ran).toHaveLength(3);
  expect(asked).toEqual([]);
});

test("a failing command stops the rest and returns its exit code", async () => {
  const { deps, ran } = fake({ codes: [0, 7] });
  expect(await runUpdate(true, deps)).toBe(7);
  expect(ran).toEqual(["brew update", "brew upgrade portyx"]);
});

test("a non-Homebrew install runs nothing and says how to update", async () => {
  const { deps, ran, printed } = fake({ execPath: "/Users/someone/portyx/dist/portyx" });
  expect(await runUpdate(true, deps)).toBe(1);
  expect(ran).toEqual([]);
  expect(printed.join("\n")).toContain("not a Homebrew install");
});

test("brew is called by absolute path, Apple silicon first then Intel", () => {
  const cmd = ["brew", "upgrade", "portyx"];
  expect(resolveBrewCommand(cmd, () => true)).toEqual([
    "/opt/homebrew/bin/brew",
    "upgrade",
    "portyx",
  ]);
  expect(resolveBrewCommand(cmd, (path) => path === "/usr/local/bin/brew")[0]).toBe(
    "/usr/local/bin/brew",
  );
  expect(resolveBrewCommand(cmd, () => false)[0]).toBe("/opt/homebrew/bin/brew");
  expect(resolveBrewCommand(["echo", "hi"], () => true)).toEqual(["echo", "hi"]);
});
