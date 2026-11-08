import { existsSync, realpathSync } from "node:fs";

/**
 * `portyx update`: upgrade a Homebrew install and restart its service. It prints
 * the commands first. In a terminal it asks before it runs them; without a
 * terminal it runs them only with `--yes`.
 */
export const UPDATE_COMMANDS: readonly (readonly string[])[] = [
  ["brew", "update"],
  ["brew", "upgrade", "portyx"],
  ["brew", "services", "restart", "portyx"],
];

/** Absolute brew locations: Apple silicon first, then Intel. Never looked up on PATH. */
export const BREW_PATHS: readonly string[] = ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"];

/** Replace a leading `brew` with its absolute path; the first path that exists wins. */
export function resolveBrewCommand(
  command: readonly string[],
  exists: (path: string) => boolean = existsSync,
): string[] {
  if (command[0] !== "brew") return [...command];
  const brew = BREW_PATHS.find((path) => exists(path)) ?? BREW_PATHS[0]!;
  return [brew, ...command.slice(1)];
}

export interface UpdateDeps {
  /** Path of the running executable. */
  execPath: string;
  /** stdin and stdout are a terminal. */
  interactive: boolean;
  /** Ask a yes/no question; true means yes. */
  confirm: (question: string) => boolean;
  /** Run one command with inherited stdio; resolves to its exit code. */
  run: (command: readonly string[]) => Promise<number>;
  print: (line: string) => void;
}

/** True when the executable lives in a Homebrew Cellar (`.../Cellar/portyx/<version>/bin`). */
export function isHomebrewInstall(execPath: string): boolean {
  return execPath.includes("/Cellar/portyx/");
}

export async function runUpdate(yes: boolean, deps: UpdateDeps): Promise<number> {
  if (!isHomebrewInstall(deps.execPath)) {
    deps.print(`This portyx is not a Homebrew install (${deps.execPath}).`);
    deps.print(
      "Update it the way you installed it. Source install: git pull && bun install && bash ops/install.sh (it rebuilds and replaces the installed binary)",
    );
    return 1;
  }
  const commandLine = UPDATE_COMMANDS.map((command) => command.join(" ")).join(" && ");
  deps.print(`portyx update runs: ${commandLine}`);

  if (!yes) {
    if (!deps.interactive) {
      deps.print("Not a terminal, so nothing ran. Re-run with --yes to run the commands.");
      return 1;
    }
    if (!deps.confirm("Run them now?")) {
      deps.print("Nothing ran.");
      return 0;
    }
  }

  for (const command of UPDATE_COMMANDS) {
    const code = await deps.run(command);
    if (code !== 0) {
      deps.print(`"${command.join(" ")}" failed with exit code ${code}. Stopped.`);
      return code;
    }
  }
  return 0;
}

/** The real dependencies for the running binary. */
export function realUpdateDeps(): UpdateDeps {
  let execPath = process.execPath;
  try {
    // brew links bin/portyx to the Cellar; resolve the link to see where it lives.
    execPath = realpathSync(execPath);
  } catch {
    // Keep the unresolved path.
  }
  return {
    execPath,
    interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    confirm: (question) => /^y(es)?$/i.test((prompt(`${question} [y/N]`) ?? "").trim()),
    run: async (command) => {
      const child = Bun.spawn(resolveBrewCommand(command), {
        stdio: ["inherit", "inherit", "inherit"],
      });
      return await child.exited;
    },
    print: (line) => console.log(line),
  };
}
