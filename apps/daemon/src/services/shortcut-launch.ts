import type { ShortcutKind } from "@shared";
import { readCapped } from "./process-output";

/**
 * Launching shortcuts: the daemon shells out to macOS `open` — `open <url>` for a
 * URL, `open -a <app>` for a native app (CLAUDE.md: the daemon is the only native
 * surface). `open` is spawned with an explicit argv (never a shell), so shell
 * injection isn't possible; validation here is about rejecting nonsense and inputs
 * `open` would misread — a non-http(s) URL scheme, or an app name that begins with
 * `-` and would be parsed as a flag (see ARCHITECTURE.md "Native inputs are untrusted").
 */

/** Absolute path: never resolve `open` through a PATH an attacker could shape. */
export { OPEN_BIN } from "./macos-tools";

import { OPEN_BIN } from "./macos-tools";
/** `open` hands off at once; a hang means something is wrong. */
export const OPEN_TIMEOUT_MS = 10_000;
/** Longest `open` stderr kept. */
const STDERR_CAP = 4096;

/** Thrown when a shortcut's target fails validation; mapped to a 400 at the route. */
export class LaunchError extends Error {}

/** Control chars (NUL, newline, etc.) have no place in a launch target. */
function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * Validate a shortcut target for its kind and return the argv tail passed to
 * `open` (after the `open` token itself). Throws `LaunchError` on bad input.
 * Pure — the actual spawn lives in `launchShortcut`, so this stays testable.
 */
export function launchArgs(kind: ShortcutKind, target: string): string[] {
  const value = target.trim();
  if (value === "") throw new LaunchError("target must not be empty");
  if (hasControlChars(value)) throw new LaunchError("target contains control characters");

  if (kind === "url") {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new LaunchError("target must be a valid URL");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new LaunchError("only http and https URLs can be launched");
    }
    return [url.href];
  }

  // app: `open -a <name|path>`. A leading `-` would be read as an `open` flag.
  if (value.startsWith("-")) throw new LaunchError("app name must not start with '-'");
  return ["-a", value];
}

/**
 * Launch a shortcut via `open`. Resolves once `open` exits 0; rejects with a
 * `LaunchError` on invalid input or a non-zero exit (e.g. no such app).
 */
export async function launchShortcut(kind: ShortcutKind, target: string): Promise<void> {
  const args = launchArgs(kind, target);
  const proc = Bun.spawn([OPEN_BIN, ...args], { stdout: "ignore", stderr: "pipe" });
  const timer = setTimeout(() => {
    try {
      proc.kill();
    } catch {
      // already exited
    }
  }, OPEN_TIMEOUT_MS);
  try {
    const [stderr, code] = await Promise.all([readCapped(proc.stderr, STDERR_CAP), proc.exited]);
    if (code !== 0) throw new LaunchError(stderr.trim() || `open exited ${code}`);
  } finally {
    clearTimeout(timer);
  }
}
