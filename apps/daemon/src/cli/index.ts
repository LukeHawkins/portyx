import { buildInfo } from "@daemon/build-info";
import { runCheck } from "./check";
import { doctorExitCode, formatChecks, realDoctorDeps, runDoctor } from "./doctor";
import { runInit } from "./init";
import { assertKnownOptions, hasFlag, resolvePort, UsageError } from "./options";
import { serve } from "./serve";
import { realUpdateDeps, runUpdate } from "./update";
import { runWidgetNew } from "./widget";

/**
 * The `portyx` command line, compiled into the same binary as the daemon.
 * `ops/build-binary.ts` generates the binary entry, which calls {@link runCli}.
 */
export const USAGE = `Usage: portyx [command] [options]

Commands:
  serve [--port N]    Run the daemon and the dashboard (the default command)
  version             Print the version
  doctor [--port N]   Check media-control, the data and rice folders, the port and Safari
  update [--yes]      Upgrade with Homebrew and restart the service (asks first)
  init [--port N]     Create the rice folder and write the AI guides into it
  widget new <id> [--port N]
                      Create a widget (a new tile) in the rice folder
  check               Compile and check every widget in the rice folder
  help                Print this help

The port is --port, else DAEMON_PORT, else 5050. For init and widget new it is the port the
guides name.`;

/** The options each command takes; anything else is a usage error. */
const OPTIONS = {
  serve: { valued: ["port"] },
  doctor: { valued: ["port"] },
  update: { flags: ["--yes", "-y"] },
  init: { valued: ["port"] },
} as const;

/** One line, for example `portyx 1.2.3 (abc1234)`. */
export function versionLine(): string {
  const info = buildInfo();
  return `portyx ${info.version}${info.commit ? ` (${info.commit})` : ""}`;
}

/**
 * Run one command. Resolves to the process exit code, or null when the command
 * keeps the process alive (`serve`).
 */
export async function main(argv: readonly string[]): Promise<number | null> {
  // No command, or only options (`portyx --port 5099`), means serve.
  const first = argv[0];
  const implicitServe = first === undefined || first.startsWith("--port");
  const [command, ...args] = implicitServe ? ["serve", ...argv] : argv;
  try {
    // `widget` and `check` take their own arguments and check them themselves.
    if (command !== "widget" && command !== "check") {
      assertKnownOptions(args, OPTIONS[command as keyof typeof OPTIONS] ?? {});
    }
    switch (command) {
      case "serve":
        await serve(resolvePort(args, process.env));
        return null;
      case "version":
      case "--version":
      case "-v":
        console.log(versionLine());
        return 0;
      case "doctor": {
        const port = resolvePort(args, process.env);
        console.log(`${versionLine()}\n`);
        const checks = await runDoctor(port, realDoctorDeps());
        console.log(formatChecks(checks));
        return doctorExitCode(checks);
      }
      case "update":
        return await runUpdate(hasFlag(args, "--yes", "-y"), realUpdateDeps());
      case "init":
        return await runInit(undefined, resolvePort(args, process.env));
      case "widget":
        return await runWidgetNew(args);
      case "check":
        return await runCheck(args);
      case "help":
      case "--help":
      case "-h":
        console.log(USAGE);
        return 0;
      default:
        throw new UsageError(`unknown command "${command}"`);
    }
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`portyx: ${error.message}\n\n${USAGE}`);
    return 2;
  }
}

/** Run the command line and exit when the command is done. */
export async function runCli(argv: readonly string[]): Promise<void> {
  const code = await main(argv);
  if (code !== null) process.exit(code);
}
