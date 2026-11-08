import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { THEME_FILE } from "@shared";
import { widgetsOff } from "../services/widget-store";

/**
 * `portyx doctor`: read-only checks of an install. It never writes a file and never
 * starts the daemon. Each check reports ok, warn (works, with a gap) or fail.
 */
export type CheckStatus = "ok" | "warn" | "fail";

export interface Check {
  name: string;
  status: CheckStatus;
  detail: string;
  /** What to do about it, when there is something to do. */
  hint?: string;
}

/** What the daemon on the port answered. */
export type PortState = "portyx" | "other" | "free";

export interface DoctorDeps {
  env: Record<string, string | undefined>;
  home: string;
  which: (command: string) => string | null;
  /** "dir", "file", or null when the path does not exist. */
  pathKind: (path: string) => Promise<"dir" | "file" | null>;
  probePort: (port: number) => Promise<PortState>;
  /** Run a command with a time limit. Resolves `code: null` on a timeout or a spawn failure. */
  spawn: (command: string[], timeoutMs: number) => Promise<{ code: number | null; stdout: string }>;
}

const SAFARI_STEPS =
  "Safari > Settings > General: set Homepage to that URL, and New windows and New tabs open with: Homepage";

/** Read the Safari `HomePage` preference. null when it cannot be read; "" when it is not set. */
async function readSafariHomePage(deps: DoctorDeps): Promise<string | null> {
  const result = await deps
    .spawn(["/usr/bin/defaults", "read", "com.apple.Safari", "HomePage"], 2000)
    .catch(() => ({ code: null, stdout: "" }));
  if (result.code === 0) return result.stdout.trim();
  // `defaults` exits 1 with "does not exist" when the key is unset. Any other failure is unknown.
  return result.code === 1 && result.stdout.trim() === "" ? "" : null;
}

/**
 * The user's customisation ("rice") folder: `PORTYX_RICE_DIR`, default
 * `~/.config/portyx` (the contract in `packages/shared/src/theme.ts`).
 */
export function riceDir(env: Record<string, string | undefined>, home: string): string {
  return env.PORTYX_RICE_DIR || join(home, ".config", "portyx");
}

/**
 * The private data folder: `PORTYX_CONFIG_DIR`, default
 * `~/Library/Application Support/portyx` (the same rule as `defaultConfigDir()`,
 * but pure, so tests never look at the real home folder).
 */
export function dataDirFor(env: Record<string, string | undefined>, home: string): string {
  return env.PORTYX_CONFIG_DIR ?? join(home, "Library", "Application Support", "portyx");
}

export async function runDoctor(port: number, deps: DoctorDeps): Promise<Check[]> {
  const checks: Check[] = [];

  const mediaControl = deps.which("media-control");
  checks.push(
    mediaControl
      ? { name: "media-control", status: "ok", detail: mediaControl }
      : {
          name: "media-control",
          status: "warn",
          detail: "not found on PATH, so Now Playing is off",
          hint: "brew install media-control",
        },
  );

  const dataDir = dataDirFor(deps.env, deps.home);
  const dataKind = await deps.pathKind(dataDir);
  if (dataKind === "file") {
    checks.push({
      name: "data folder",
      status: "fail",
      detail: `${dataDir} is a file, not a folder`,
      hint: "move the file away, then restart portyx",
    });
  } else if (dataKind === null) {
    checks.push({
      name: "data folder",
      status: "warn",
      detail: `${dataDir} does not exist yet`,
      hint: "portyx creates it on first start",
    });
  } else {
    const hasConfig = (await deps.pathKind(join(dataDir, "config.json"))) === "file";
    checks.push({
      name: "data folder",
      status: "ok",
      detail: `${dataDir} (${hasConfig ? "config.json present" : "no config.json yet"})`,
    });
  }

  const rice = riceDir(deps.env, deps.home);
  const riceKind = await deps.pathKind(rice);
  if (riceKind === "file") {
    checks.push({
      name: "rice folder",
      status: "fail",
      detail: `${rice} is a file, not a folder`,
      hint: "move the file away to customise portyx",
    });
  } else if (riceKind === null) {
    checks.push({
      name: "rice folder",
      status: "ok",
      detail: `${rice} not created (optional)`,
      hint: `to customise portyx: mkdir -p "${rice}" and add ${THEME_FILE}`,
    });
  } else {
    const hasTheme = (await deps.pathKind(join(rice, THEME_FILE))) === "file";
    checks.push({
      name: "rice folder",
      status: "ok",
      detail: `${rice} (${hasTheme ? `${THEME_FILE} present` : `no ${THEME_FILE}`})`,
    });
  }

  checks.push(
    widgetsOff(deps.env)
      ? {
          name: "widgets",
          status: "ok",
          detail: "off on this Mac (PORTYX_WIDGETS=off)",
          hint: "unset PORTYX_WIDGETS and restart portyx to turn widgets on",
        }
      : { name: "widgets", status: "ok", detail: "on" },
  );

  const portState = await deps.probePort(port);
  if (portState === "portyx") {
    checks.push({ name: "port", status: "ok", detail: `portyx answers on :${port}` });
  } else if (portState === "other") {
    checks.push({
      name: "port",
      status: "fail",
      detail: `another program uses :${port}`,
      hint: "stop it, or run portyx on another port (DAEMON_PORT)",
    });
  } else {
    checks.push({
      name: "port",
      status: "warn",
      detail: `nothing listens on :${port}`,
      hint: "brew services start portyx",
    });
  }

  const url = `http://localhost:${port}`;
  const homePage = await readSafariHomePage(deps);
  const sameHome =
    homePage !== null &&
    homePage
      .trim()
      .replace(/\/+$/, "")
      .replace(/^http:\/\/127\.0\.0\.1(?=:|$)/, "http://localhost") === url;
  if (sameHome) {
    checks.push({ name: "Safari", status: "ok", detail: `homepage: ${url}` });
  } else if (homePage === null) {
    checks.push({
      name: "Safari",
      status: "warn",
      detail: `could not check the Safari homepage (want ${url})`,
      hint: SAFARI_STEPS,
    });
  } else {
    checks.push({
      name: "Safari",
      status: "warn",
      detail:
        homePage === ""
          ? `homepage not set (want ${url})`
          : `homepage is ${homePage} (want ${url})`,
      hint: SAFARI_STEPS,
    });
  }

  return checks;
}

const SYMBOL: Record<CheckStatus, string> = { ok: "✓", warn: "!", fail: "✗" };

/** Human-readable report, one check per line plus an indented hint. */
export function formatChecks(checks: readonly Check[]): string {
  const width = Math.max(...checks.map((check) => check.name.length));
  const lines: string[] = [];
  for (const check of checks) {
    lines.push(`${SYMBOL[check.status]} ${check.name.padEnd(width)}  ${check.detail}`);
    if (check.hint) lines.push(`  ${" ".repeat(width)}  → ${check.hint}`);
  }
  return lines.join("\n");
}

/** Exit code: 1 when any check failed, else 0. */
export function doctorExitCode(checks: readonly Check[]): number {
  return checks.some((check) => check.status === "fail") ? 1 : 0;
}

/** Ask the port for `/api/health` and classify the answer. */
export async function probePort(port: number): Promise<PortState> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(1500),
    });
    const body = (await res.json().catch(() => null)) as { service?: unknown } | null;
    return body?.service === "portyx-daemon" ? "portyx" : "other";
  } catch (error) {
    const code = (error as { code?: string }).code;
    return code === "ConnectionRefused" || code === "ECONNREFUSED" ? "free" : "other";
  }
}

/** The real dependencies for the running binary. */
export function realDoctorDeps(): DoctorDeps {
  return {
    env: process.env,
    home: homedir(),
    which: (command) => Bun.which(command),
    pathKind: async (path) => {
      try {
        return (await stat(path)).isDirectory() ? "dir" : "file";
      } catch {
        return null;
      }
    },
    probePort,
    spawn: async (command, timeoutMs) => {
      try {
        const proc = Bun.spawn(command, { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
        const timer = setTimeout(() => proc.kill(), timeoutMs);
        const [stdout, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
        clearTimeout(timer);
        return { code: proc.killed ? null : code, stdout };
      } catch {
        return { code: null, stdout: "" };
      }
    },
  };
}
