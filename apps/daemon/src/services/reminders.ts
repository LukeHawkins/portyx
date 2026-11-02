/**
 * The daemon's native bridge to the macOS **Reminders** app, over `osascript`
 * (JavaScript for Automation). CLAUDE.md: the daemon is the only native surface.
 *
 * Why JXA over AppleScript: JXA `JSON.stringify`s structured results cleanly, and
 * `osascript` passes its trailing command-line args to the script's `run(argv)`.
 * So every untrusted value (a to-do title, a reminder id) travels as an `argv`
 * element and is **never** interpolated into the script source — the script text
 * below is a fixed constant. That closes the AppleScript/JXA injection vector by
 * construction (verified: `$(rm -rf /)`, `a;b`, and quotes pass through as inert
 * data). The `--` guards a leading-dash title from being read as an option.
 *
 * Reminders' scripting bridge is cold-slow (a first call can take ~10s while the
 * app wakes / iCloud settles) and warm-fast (~0.3s), and any call can be denied
 * (TCC) or hit a vanished id — so this is a slow, fallible background surface.
 * `todo-sync.ts` treats it as such and keeps the UI on the local cache; every
 * shell-out is bounded by a timeout. Parsing lives apart from the spawn to stay
 * testable without the binary, the app, or a real `osascript`.
 */

import { readCapped } from "./process-output";

/** One reminder as the bridge reports it (the fields the to-do list maps to). */
export interface ReminderRecord {
  /** Reminders' stable item id, e.g. `x-apple-reminder://<uuid>`. */
  id: string;
  title: string;
  completed: boolean;
}

/**
 * The native surface the sync engine depends on. Defaulted to the real
 * `osascript`-backed implementation below; tests inject a fake so the engine and
 * routes run without the binary, the Reminders app, or any spawn.
 */
export interface RemindersProbes {
  /** Every *incomplete* reminder in the target list (the default list when omitted). */
  list(listName?: string): Promise<ReminderRecord[]>;
  /** Create a reminder; resolves to its new Reminders id. */
  create(title: string, listName?: string): Promise<string>;
  /** Set a reminder's completed flag by id. */
  setCompleted(id: string, completed: boolean): Promise<void>;
  /** Rename a reminder by id. */
  setTitle(id: string, title: string): Promise<void>;
  /** Delete a reminder by id. */
  remove(id: string): Promise<void>;
}

/** Thrown when an `osascript` call fails (denied TCC, missing list, vanished id, timeout). */
export class RemindersError extends Error {}

/**
 * The one JXA script for every operation, dispatched on `argv[0]`. A fixed string:
 * all user data arrives via `argv[1..]`, never spliced in here. Returns JSON on
 * stdout; throwing inside JXA makes `osascript` exit non-zero (→ `RemindersError`).
 */
const BRIDGE_SCRIPT = `
function run(argv) {
  const R = Application("Reminders");
  const op = argv[0];
  const listFor = (name) => (name ? R.lists.byName(name) : R.defaultList());

  if (op === "list") {
    // Only *incomplete* reminders: a completed to-do leaves the active list, and a
    // long-lived Reminders account can hold thousands of done items we shouldn't drag
    // around. Reminders filters server-side via whose(), so we never read the rest.
    const rems = listFor(argv[1]).reminders.whose({ completed: false });
    const ids = rems.id();
    const names = rems.name();
    const out = [];
    for (let i = 0; i < ids.length; i++) {
      out.push({ id: ids[i], title: names[i], completed: false });
    }
    return JSON.stringify(out);
  }
  if (op === "create") {
    const r = R.Reminder({ name: argv[1] });
    listFor(argv[2]).reminders.push(r);
    return JSON.stringify({ id: r.id() });
  }
  if (op === "complete") {
    R.reminders.byId(argv[1]).completed = (argv[2] === "true");
    return JSON.stringify({ ok: true });
  }
  if (op === "title") {
    R.reminders.byId(argv[1]).name = argv[2];
    return JSON.stringify({ ok: true });
  }
  if (op === "remove") {
    R.delete(R.reminders.byId(argv[1]));
    return JSON.stringify({ ok: true });
  }
  throw new Error("unknown op: " + op);
}
`;

/** A shell-out can hang (Reminders mid-sync); bound every call so a stuck one can't wedge the queue. */
const JXA_TIMEOUT_MS = 15_000;
/** Longest stdout or stderr kept from one `osascript` run. */
const OUTPUT_CAP = 1024 * 1024;
/** Absolute path: never resolve `osascript` through PATH. */
export const OSASCRIPT_BIN = "/usr/bin/osascript";

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Parse the bridge's `list` output (a JSON array) into records, dropping any
 * malformed element rather than throwing — the daemon must tolerate whatever the
 * scripting bridge returns. Pure: the shell-out lives in `defaultProbes.list`.
 */
export function parseReminderList(stdout: string): ReminderRecord[] {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: ReminderRecord[] = [];
  for (const item of parsed) {
    if (!isObject(item)) continue;
    if (typeof item.id !== "string" || item.id.length === 0) continue;
    if (typeof item.title !== "string") continue;
    out.push({ id: item.id, title: item.title, completed: item.completed === true });
  }
  return out;
}

/** Parse the bridge's `create` output (`{ id }`) into the new id, or `null` if absent. */
export function parseCreatedId(stdout: string): string | null {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (isObject(parsed) && typeof parsed.id === "string" && parsed.id.length > 0) {
      return parsed.id;
    }
  } catch {
    // fall through
  }
  return null;
}

/**
 * True when `PORTYX_DISABLE_REMINDERS=1`: the daemon must never touch Apple Reminders
 * (preview and test instances share the Mac with the real daemon). Read at call time.
 */
export function remindersDisabled(): boolean {
  return process.env.PORTYX_DISABLE_REMINDERS === "1";
}

/** Spawn the bridge (inferring the narrowed piped-stdio type), mapping a spawn failure to our error. */
function spawnBridge(args: readonly string[]) {
  // Last line of defence for Reminders: no Reminders `osascript` runs when disabled
  // (the folder dialog in routes/system.ts is the only other `osascript` spawn).
  if (remindersDisabled()) throw new RemindersError("Reminders is disabled");
  try {
    return Bun.spawn([OSASCRIPT_BIN, "-l", "JavaScript", "-e", BRIDGE_SCRIPT, "--", ...args], {
      stdout: "pipe",
      stderr: "pipe",
    });
  } catch {
    throw new RemindersError("osascript could not be spawned");
  }
}

/**
 * Run the bridge script with `args` as `argv`, returning stdout. Reads stdout and
 * stderr concurrently (so a full stderr pipe can't deadlock the stdout read), and
 * kills the process if it outruns the timeout. Any non-zero exit throws.
 */
async function runJxa(
  args: readonly string[],
  timeoutMs: number = JXA_TIMEOUT_MS,
): Promise<string> {
  const proc = spawnBridge(args);
  const timer = setTimeout(() => {
    try {
      proc.kill();
    } catch {
      // already exited
    }
  }, timeoutMs);
  try {
    const [stdout, stderr] = await Promise.all([
      readCapped(proc.stdout, OUTPUT_CAP),
      readCapped(proc.stderr, OUTPUT_CAP),
    ]);
    const code = await proc.exited;
    if (code !== 0) {
      throw new RemindersError(stderr.trim() || `osascript exited with code ${code}`);
    }
    return stdout;
  } finally {
    clearTimeout(timer);
  }
}

/** The real `osascript`/JXA-backed surface used by the running daemon. */
export const defaultProbes: RemindersProbes = {
  async list(listName) {
    return parseReminderList(await runJxa(listName ? ["list", listName] : ["list"]));
  },
  async create(title, listName) {
    const stdout = await runJxa(listName ? ["create", title, listName] : ["create", title]);
    const id = parseCreatedId(stdout);
    if (id === null) throw new RemindersError("Reminders create returned no id");
    return id;
  },
  async setCompleted(id, completed) {
    await runJxa(["complete", id, String(completed)]);
  },
  async setTitle(id, title) {
    await runJxa(["title", id, title]);
  },
  async remove(id) {
    await runJxa(["remove", id]);
  },
};
