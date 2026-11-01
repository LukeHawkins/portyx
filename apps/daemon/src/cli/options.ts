/**
 * Port the installed product serves on: the launchd source install and the
 * Homebrew service both use :5050, so the Safari homepage stays the same across
 * install methods. (`bun run start` from source keeps its own 37292 default.)
 */
export const DEFAULT_PORT = 5050;

/** A CLI usage error: printed with the usage text, exit code 2. */
export class UsageError extends Error {}

/** Read `--name value` or `--name=value` from the arguments, or undefined. */
export function flagValue(args: readonly string[], name: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === `--${name}`) {
      const next = args[i + 1];
      if (next === undefined || next.startsWith("--")) {
        throw new UsageError(`--${name} needs a value`);
      }
      return next;
    }
    if (arg.startsWith(`--${name}=`)) return arg.slice(name.length + 3);
  }
  return undefined;
}

/** True when a boolean flag (`--yes`) or one of its aliases (`-y`) is present. */
export function hasFlag(args: readonly string[], ...names: string[]): boolean {
  return args.some((arg) => names.includes(arg));
}

/**
 * Throw a {@link UsageError} for any option the command does not take. `valued`
 * options (`port`) consume the next argument; `flags` are exact (`--yes`, `-y`).
 */
export function assertKnownOptions(
  args: readonly string[],
  allowed: { valued?: readonly string[]; flags?: readonly string[] },
): void {
  const valued = allowed.valued ?? [];
  const flags = allowed.flags ?? [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (flags.includes(arg)) continue;
    const name = valued.find((n) => arg === `--${n}` || arg.startsWith(`--${n}=`));
    if (name) {
      if (arg === `--${name}`) i++;
      continue;
    }
    throw new UsageError(
      arg.startsWith("-") ? `unknown option "${arg}"` : `unexpected argument "${arg}"`,
    );
  }
}

/** The port to use: `--port`, else `DAEMON_PORT`, else {@link DEFAULT_PORT}. */
export function resolvePort(
  args: readonly string[],
  env: Record<string, string | undefined>,
): number {
  const flag = flagValue(args, "port");
  if (flag !== undefined) return parsePort(flag, "--port");
  const fromEnv = env.DAEMON_PORT;
  if (fromEnv) return parsePort(fromEnv, "DAEMON_PORT");
  return DEFAULT_PORT;
}

function parsePort(value: string, source: string): number {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new UsageError(`${source} must be a port number from 1 to 65535 (got "${value}")`);
  }
  return port;
}
