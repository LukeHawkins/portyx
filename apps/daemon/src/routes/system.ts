import type { ChooseFolderResponse } from "@shared";
import { Hono } from "hono";
import { readCapped } from "../services/process-output";

/** Result of running a command. Injected so tests never open a real dialog. */
export interface SpawnResult {
  code: number;
  stdout: string;
  stderr: string;
}
/** `signal` aborts (kills) the process. */
export type SpawnFn = (cmd: string[], signal?: AbortSignal) => Promise<SpawnResult>;

/** The user may take a while to pick a folder, but not forever. */
export const DIALOG_TIMEOUT_MS = 120_000;

/** Absolute path: never resolve `osascript` through PATH. */
export const OSASCRIPT_BIN = "/usr/bin/osascript";
/** Longest stdout or stderr kept from the dialog (a path or one error line). */
const OUTPUT_CAP = 64 * 1024;

const CHOOSE_FOLDER_SCRIPT = 'POSIX path of (choose folder with prompt "Choose a folder")';

export const realSpawn: SpawnFn = async (cmd, signal) => {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe", signal });
  const [stdout, stderr, code] = await Promise.all([
    readCapped(proc.stdout, OUTPUT_CAP),
    readCapped(proc.stderr, OUTPUT_CAP),
    proc.exited,
  ]);
  return { code, stdout, stderr };
};

/** Bun passes its server as `c.env.server`; `timeout(req, 0)` lifts the idle timeout. */
function disableIdleTimeout(env: unknown, req: Request): void {
  const server = (env as { server?: { timeout?: (r: Request, s: number) => void } } | undefined)
    ?.server;
  server?.timeout?.(req, 0);
}

/** `/api/system`: native OS helpers the browser cannot do itself. */
export function systemRoutes(spawn: SpawnFn = realSpawn, timeoutMs = DIALOG_TIMEOUT_MS): Hono {
  let dialogOpen = false;
  return new Hono().post("/choose-folder", async (c) => {
    if (dialogOpen) {
      return c.json({ error: "a folder dialog is already open", code: "dialog_open" }, 409);
    }
    dialogOpen = true;
    // The dialog stays open as long as the user likes: Bun's 10 s idle timeout would drop us.
    disableIdleTimeout(c.env, c.req.raw);

    const abort = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      abort.abort();
    }, timeoutMs);

    let result: SpawnResult;
    try {
      result = await spawn([OSASCRIPT_BIN, "-e", CHOOSE_FOLDER_SCRIPT], abort.signal);
    } catch {
      if (timedOut) return c.json({ path: null } satisfies ChooseFolderResponse);
      return c.json({ error: "could not open the folder dialog", code: "dialog_failed" }, 500);
    } finally {
      clearTimeout(timer);
      dialogOpen = false;
    }
    if (timedOut) return c.json({ path: null } satisfies ChooseFolderResponse);
    if (result.code !== 0) {
      // AppleScript error -128 = the user cancelled. That is not a failure.
      if (result.stderr.includes("(-128)") || /user canceled/i.test(result.stderr)) {
        return c.json({ path: null } satisfies ChooseFolderResponse);
      }
      return c.json({ error: "the folder dialog failed", code: "dialog_failed" }, 500);
    }
    let path = result.stdout.trim();
    if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
    if (!path.startsWith("/")) {
      return c.json({ error: "the folder dialog returned no path", code: "dialog_failed" }, 500);
    }
    return c.json({ path } satisfies ChooseFolderResponse);
  });
}
