import { dlopen, FFIType, ptr } from "bun:ffi";
import { spawn } from "node:child_process";
import { closeSync, createReadStream } from "node:fs";
import { NOW_PLAYING_COMMANDS, type NowPlayingCommand } from "@shared";
import { readBodyCapped } from "./bounded-fetch";

/**
 * The daemon's native Now Playing primitives: stream live media state from
 * `media-control stream` (a long-lived process that pushes an event whenever the
 * track, play state, or position changes — no polling), read a one-shot snapshot
 * (`get`, for seeding), fetch artwork, and pass transport commands through
 * (CLAUDE.md: the daemon is the only native surface). We use `media-control`
 * rather than `nowplaying-cli` because macOS 15.4 added entitlement checks to
 * the private MediaRemote framework that lock unentitled CLIs out — `get`
 * returns nothing on 15.4+. `media-control` reaches MediaRemote through an
 * entitled system binary, so it keeps working (incl. browser media like
 * YouTube Music). Stream emits line-delimited JSON: a full snapshot (`diff:false`)
 * then partial diffs (`diff:true`, only the changed keys), so parsing/merging
 * stays defensive and pure — apart from the shell-outs — to stay testable without
 * the binary. The stream runs on a pty (see `openPty`) so it line-buffers; piped
 * to an ordinary pipe `media-control` block-buffers and changes arrive minutes late.
 */

/** Raw media state read from `media-control`, normalised. Position fields are seconds. */
export interface NowPlayingRaw {
  title: string;
  artist?: string;
  album?: string;
  /** Total track length in seconds, when reported. */
  duration?: number;
  /** Playback position in seconds, when reported (sampled at `elapsedAt`). */
  elapsed?: number;
  /** Epoch ms when `elapsed` was sampled (`media-control`'s `timestamp`), when present. */
  elapsedAt?: number;
  /** Whether playback is advancing. */
  playing: boolean;
}

/** Artwork bytes plus the MIME type to serve them as. */
export interface NowPlayingArtwork {
  data: Uint8Array;
  contentType: string;
}

/**
 * The native surface the monitor depends on. Defaulted to the real
 * `media-control`-backed implementation below; tests inject fakes so the
 * monitor runs without the binary, the media system, or any spawn.
 */
export interface NowPlayingProbes {
  /**
   * Subscribe to live media state. `onState` is called with the current track
   * (or `null` when nothing is playing) on every change `media-control` reports.
   * Returns a stop function that ends the subscription. Resilient: the underlying
   * stream is respawned if it exits while still subscribed. `onAvailable` (optional)
   * is called with `false` when `media-control` is missing or keeps failing to start,
   * and with `true` once it runs again.
   */
  stream(
    onState: (state: NowPlayingRaw | null) => void,
    onAvailable?: (available: boolean) => void,
  ): () => void;
  /** One-shot current media state, or `null` when nothing is playing (used to seed). */
  read(): Promise<NowPlayingRaw | null>;
  /** Current artwork bytes, or `null` when none is available. */
  artwork(): Promise<NowPlayingArtwork | null>;
  /** Issue a validated transport command. */
  control(command: NowPlayingCommand): Promise<void>;
}

/** Thrown when a transport command isn't one we recognise; mapped to a 400 at the route. */
export class NowPlayingError extends Error {}

/**
 * Maps our transport contract (`NOW_PLAYING_COMMANDS`) to `media-control`'s verb
 * names. Kept here so the allowlist and the spawn argument stay in lockstep.
 */
const CONTROL_VERBS: Record<NowPlayingCommand, string> = {
  play: "play",
  pause: "pause",
  togglePlayPause: "toggle-play-pause",
  next: "next-track",
  previous: "previous-track",
};

/** A string field is "absent" when missing or blank; `media-control` emits `""` for unknowns. */
function stringField(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** A numeric field; ignore anything non-finite (e.g. missing, garbage). */
function numberField(value: unknown): number | undefined {
  if (typeof value !== "number") return undefined;
  return Number.isFinite(value) ? value : undefined;
}

/** Parse an ISO timestamp into epoch ms, or `undefined` if it isn't a valid date. */
function parseTimestamp(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : undefined;
}

/** Parse a `media-control get` payload into a plain object, or `null` if it isn't one. */
function parsePayload(stdout: string): Record<string, unknown> | null {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed !== null && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Normalise a parsed `media-control` payload (from `get` or an accumulated
 * stream state) into our shape — or `null` when nothing meaningful is playing
 * (no title, or an empty `{}`). Pure, so the loose parsing stays testable.
 */
export function extractRaw(payload: Record<string, unknown>): NowPlayingRaw | null {
  const title = stringField(payload.title);
  // No title means no track the dashboard can show — treat as nothing playing.
  if (title === undefined) return null;

  // Prefer the explicit `playing` boolean; fall back to playbackRate > 0 when
  // it's absent (ambiguous → default to not-playing, so the play button shows).
  const rate = numberField(payload.playbackRate);
  const raw: NowPlayingRaw = {
    title,
    playing:
      typeof payload.playing === "boolean" ? payload.playing : rate !== undefined && rate > 0,
  };
  const artist = stringField(payload.artist);
  if (artist) raw.artist = artist;
  const album = stringField(payload.album);
  if (album) raw.album = album;
  const duration = numberField(payload.duration);
  if (duration !== undefined && duration > 0) raw.duration = duration;
  const elapsed = numberField(payload.elapsedTime);
  if (elapsed !== undefined && elapsed >= 0) {
    raw.elapsed = elapsed;
    // `elapsed` is the position *at* `timestamp`; carry the sample time so the
    // client anchors the bar correctly rather than treating it as "now".
    const elapsedAt = parseTimestamp(payload.timestamp);
    if (elapsedAt !== undefined) raw.elapsedAt = elapsedAt;
  }
  return raw;
}

/**
 * Parse the stdout of `media-control get` (a single JSON object) into normalised
 * state — or `null` when nothing meaningful is playing. The shell-out lives in
 * `defaultProbes.read`, so this stays testable without the binary.
 */
export function parseNowPlaying(stdout: string): NowPlayingRaw | null {
  const payload = parsePayload(stdout);
  return payload === null ? null : extractRaw(payload);
}

/**
 * A `media-control stream` line is `{ type, diff, payload }`: a full snapshot
 * (`diff:false` — replaces accumulated state, incl. an empty `{}` reset when
 * playback stops) or a partial update (`diff:true` — merge the changed keys onto
 * what we've accumulated). Fold one line onto the accumulator, returning the new
 * state object (the *same* reference when the line is noise — a heartbeat, blank
 * line, or non-`data` event — so callers can cheaply skip no-op emits). Pure.
 */
export function applyStreamLine(
  acc: Record<string, unknown>,
  line: string,
): Record<string, unknown> {
  const trimmed = line.trim();
  if (trimmed.length === 0) return acc;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return acc;
  }
  if (parsed === null || typeof parsed !== "object") return acc;
  const event = parsed as { type?: unknown; diff?: unknown; payload?: unknown };
  if (event.type !== "data") return acc;
  const payload = event.payload;
  if (payload === null || typeof payload !== "object") return acc;
  return event.diff === true
    ? { ...acc, ...(payload as Record<string, unknown>) }
    : { ...(payload as Record<string, unknown>) };
}

/**
 * Parse the stdout of `media-control get` into artwork from its `artworkData`
 * (base64) and `artworkMimeType` keys, or `null` when there's none. Pure, like
 * `parseNowPlaying`.
 */
export function parseArtwork(stdout: string): NowPlayingArtwork | null {
  const payload = parsePayload(stdout);
  if (payload === null) return null;

  const base64 = stringField(payload.artworkData);
  if (base64 === undefined) return null;
  let data: Buffer;
  try {
    data = Buffer.from(base64, "base64");
  } catch {
    return null;
  }
  if (data.length === 0) return null;
  return { data, contentType: stringField(payload.artworkMimeType) ?? "image/jpeg" };
}

/** First backoff before respawning `media-control stream` if it exits while subscribed. */
const STREAM_RESPAWN_MS = 1_000;
/** Backoff ceiling: a binary that keeps dying is retried once a minute at most. */
export const STREAM_RESPAWN_MAX_MS = 60_000;
/** A run that stayed up this long counts as healthy and resets the backoff. */
const STREAM_HEALTHY_MS = 30_000;
/** Consecutive short-lived runs after which `media-control` counts as unavailable. */
export const UNAVAILABLE_AFTER_FAILURES = 3;
/** Longest unterminated line kept in the stream buffer (bytes of text). */
export const MAX_LINE_BUFFER = 1_048_576;
/** Timeout for `media-control get` (with artwork it prints a large base64 blob). */
export const GET_TIMEOUT_MS = 5_000;
/** Most stdout bytes read from `media-control get`; a larger answer counts as a failure. */
export const GET_MAX_BYTES = 1_048_576;
/** Timeout for a transport command. */
export const CONTROL_TIMEOUT_MS = 5_000;

/** Respawn delay after `failures` consecutive short-lived runs: 1 s doubling, capped at 60 s. */
export function respawnDelay(failures: number): number {
  const exp = Math.max(0, failures - 1);
  return Math.min(STREAM_RESPAWN_MAX_MS, STREAM_RESPAWN_MS * 2 ** Math.min(exp, 16));
}

/**
 * Add `chunk` to the line buffer and split off complete lines. If the unterminated
 * remainder exceeds `max`, it is dropped (a runaway line must not grow without bound).
 */
export function splitLines(
  buffer: string,
  chunk: string,
  max = MAX_LINE_BUFFER,
): { lines: string[]; rest: string } {
  const parts = (buffer + chunk).split("\n");
  const rest = parts.pop() ?? "";
  return { lines: parts, rest: rest.length > max ? "" : rest };
}

/** `dlopen` libutil's `openpty(3)`; factored out so the memo can infer its type. */
function dlopenOpenpty() {
  return dlopen("/usr/lib/libutil.dylib", {
    openpty: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr],
      returns: FFIType.int,
    },
  });
}

/**
 * `openpty(3)` from libutil (re-exported by libSystem on macOS), loaded lazily so
 * merely importing this module — for the pure parsers, in tests — never touches
 * FFI. Memoised: one `dlopen` for the daemon's lifetime.
 */
let ptyLib: ReturnType<typeof dlopenOpenpty> | null = null;
function loadOpenpty() {
  if (!ptyLib) ptyLib = dlopenOpenpty();
  return ptyLib.symbols.openpty;
}

/**
 * Allocate a pseudo-terminal, returning its master/slave fds. We run
 * `media-control stream` with the slave as its stdout so it sees a TTY and
 * *line*-buffers — piped to an ordinary pipe its stdio block-buffers, so change
 * events (a pause, a track switch) sit unflushed for minutes and Now Playing
 * reads perpetually stale. macOS ships no `stdbuf`, and `script` needs a
 * controlling terminal the daemon (launchd/headless) lacks, so we open the pty
 * directly. Caller spawns onto `slaveFd`, then closes its own copy of it (so the
 * master sees EOF when the child exits) and reads from `masterFd`.
 */
function openPty(): { masterFd: number; slaveFd: number } {
  const openpty = loadOpenpty();
  const master = new Int32Array(1);
  const slave = new Int32Array(1);
  // termios + winsize default to NULL — a sane raw-ish line discipline is fine;
  // the only output mangling (\n → \r\n) is absorbed by applyStreamLine's trim.
  const rc = openpty(ptr(master), ptr(slave), null, null, null);
  if (rc !== 0) throw new Error(`openpty failed (rc=${rc})`);
  return { masterFd: master[0], slaveFd: slave[0] };
}

/**
 * Run a command, returning stdout, or `null` if it can't be spawned or does not
 * finish within `timeoutMs` (the process is killed). With `maxBytes`, stdout longer than
 * that kills the process and returns `null`. Never throws.
 */
export async function runCommand(
  cmd: readonly string[],
  timeoutMs: number,
  capture = true,
  maxBytes?: number,
): Promise<string | null> {
  let proc: ReturnType<typeof Bun.spawn> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    proc = Bun.spawn([...cmd], { stdout: capture ? "pipe" : "ignore", stderr: "ignore" });
    const child = proc;
    const work = (async () => {
      if (!capture) {
        await child.exited;
        return "";
      }
      const body = new Response(child.stdout as ReadableStream);
      if (maxBytes === undefined) {
        const stdout = await body.text();
        await child.exited;
        return stdout;
      }
      const { bytes, truncated } = await readBodyCapped(body, maxBytes);
      if (truncated) {
        try {
          child.kill();
        } catch {
          // Already gone.
        }
        return null;
      }
      await child.exited;
      return new TextDecoder().decode(bytes);
    })();
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // Already gone.
        }
        resolve(null);
      }, timeoutMs);
    });
    return await Promise.race([work, timeout]);
  } catch {
    // Binary missing or unspawnable → no state, never a daemon crash.
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Run `media-control get …`, returning stdout, or `null` if it fails or times out. */
function runGet(extraArgs: readonly string[] = []): Promise<string | null> {
  return runCommand(["media-control", "get", ...extraArgs], GET_TIMEOUT_MS, true, GET_MAX_BYTES);
}

/** The real `media-control`-backed surface used by the running daemon. */
export const defaultProbes: NowPlayingProbes = {
  stream(onState, onAvailable) {
    let stopped = false;
    let child: ReturnType<typeof spawn> | null = null;
    let readStream: ReturnType<typeof createReadStream> | null = null;
    // Consecutive short-lived runs; drives the exponential respawn backoff.
    let failures = 0;

    // One run of the long-lived stream. On clean/dirty exit it reschedules
    // itself (unless stopped), so a crashed `media-control` self-heals.
    const run = async () => {
      if (stopped) return;
      let acc: Record<string, unknown> = {};
      const startedAt = Date.now();
      const scheduleRespawn = () => {
        if (stopped) return;
        const healthy = Date.now() - startedAt >= STREAM_HEALTHY_MS;
        failures = healthy ? 1 : failures + 1;
        if (!healthy && failures >= UNAVAILABLE_AFTER_FAILURES) onAvailable?.(false);
        setTimeout(run, respawnDelay(failures));
      };

      // Run the stream on a pty so it line-buffers (a plain pipe block-buffers
      // and changes arrive minutes late — see openPty).
      let masterFd: number;
      let slaveFd: number;
      try {
        ({ masterFd, slaveFd } = openPty());
      } catch {
        // No pty (should never happen on macOS) → nothing to stream; retry.
        onState(null);
        scheduleRespawn();
        return;
      }

      // node:child_process (not Bun.spawn) so we can hand the slave fd straight
      // to the child's stdout. A missing binary surfaces as an async `error`
      // event, not a throw, so handle it there (and never let it crash the daemon).
      child = spawn("media-control", ["stream", "--no-artwork"], {
        stdio: ["ignore", slaveFd, "ignore"],
      });
      child.on("error", (err: NodeJS.ErrnoException) => {
        // ENOENT: `media-control` is not installed, so the tile shows a setup hint.
        if (err.code === "ENOENT") onAvailable?.(false);
        onState(null);
        readStream?.destroy(); // unblock the read loop so it respawns
      });
      // The child now owns the slave; drop our copy so the master reads EOF when
      // it exits, rather than hanging forever on a half-open pty.
      closeSync(slaveFd);

      readStream = createReadStream("", { fd: masterFd, autoClose: true });
      const decoder = new TextDecoder();
      let buffer = "";
      try {
        for await (const chunk of readStream) {
          // `media-control stream` emits one JSON object per line (the pty turns
          // each `\n` into `\r\n`; applyStreamLine's trim absorbs the `\r`).
          const split = splitLines(buffer, decoder.decode(chunk as Uint8Array, { stream: true }));
          buffer = split.rest;
          for (const line of split.lines) {
            if (line.trim() !== "") onAvailable?.(true);
            const next = applyStreamLine(acc, line);
            if (next !== acc) {
              acc = next;
              onState(extractRaw(acc));
            }
          }
        }
      } catch {
        // Read error (incl. the EIO/"Premature close" when the pty tears down) →
        // fall through and respawn.
      }
      // The process ended (exit, kill, or read error). Respawn with backoff unless stopped.
      scheduleRespawn();
    };

    void run();
    return () => {
      stopped = true;
      readStream?.destroy(); // ends the read loop and closes the master fd
      try {
        child?.kill();
      } catch {
        // Already gone.
      }
    };
  },
  async read() {
    // `--no-artwork` skips the few-hundred-KB base64 blob the SPA doesn't need
    // here — the artwork bytes are fetched separately, once per track.
    const stdout = await runGet(["--no-artwork"]);
    return stdout === null ? null : parseNowPlaying(stdout);
  },
  async artwork() {
    const stdout = await runGet();
    return stdout === null ? null : parseArtwork(stdout);
  },
  async control(command) {
    // Untrusted input from the route: only ever spawn a known verb.
    const verb = CONTROL_VERBS[command];
    if (!NOW_PLAYING_COMMANDS.includes(command) || verb === undefined) {
      throw new NowPlayingError(`unknown command: ${command}`);
    }
    await runCommand(["media-control", verb], CONTROL_TIMEOUT_MS, false);
  },
};
