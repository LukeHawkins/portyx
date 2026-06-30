import { NOW_PLAYING_COMMANDS, type NowPlayingCommand } from "@shared";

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
 * the binary.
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
   * stream is respawned if it exits while still subscribed.
   */
  stream(onState: (state: NowPlayingRaw | null) => void): () => void;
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

/** Backoff before respawning `media-control stream` if it exits while subscribed. */
const STREAM_RESPAWN_MS = 1_000;

/** Run `media-control get …`, returning stdout, or `null` if it can't be spawned. */
async function runGet(extraArgs: readonly string[] = []): Promise<string | null> {
  try {
    const proc = Bun.spawn(["media-control", "get", ...extraArgs], {
      stdout: "pipe",
      stderr: "ignore",
    });
    const stdout = await new Response(proc.stdout).text();
    await proc.exited;
    return stdout;
  } catch {
    // Binary missing or unspawnable → no state, never a daemon crash.
    return null;
  }
}

/** The real `media-control`-backed surface used by the running daemon. */
export const defaultProbes: NowPlayingProbes = {
  stream(onState) {
    let stopped = false;
    let proc: ReturnType<typeof Bun.spawn> | null = null;

    // One run of the long-lived stream. On clean/dirty exit it reschedules
    // itself (unless stopped), so a crashed `media-control` self-heals.
    const run = async () => {
      if (stopped) return;
      let acc: Record<string, unknown> = {};
      try {
        proc = Bun.spawn(["media-control", "stream", "--no-artwork"], {
          stdout: "pipe",
          stderr: "ignore",
        });
      } catch {
        // Binary missing/unspawnable → nothing playing; retry in case it appears.
        onState(null);
        if (!stopped) setTimeout(run, STREAM_RESPAWN_MS);
        return;
      }
      const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          // `media-control stream` emits one JSON object per line.
          let nl = buffer.indexOf("\n");
          while (nl >= 0) {
            const line = buffer.slice(0, nl);
            buffer = buffer.slice(nl + 1);
            const next = applyStreamLine(acc, line);
            if (next !== acc) {
              acc = next;
              onState(extractRaw(acc));
            }
            nl = buffer.indexOf("\n");
          }
        }
      } catch {
        // Read error → fall through and respawn.
      }
      // The process ended (exit, kill, or read error). Respawn unless stopped.
      if (!stopped) setTimeout(run, STREAM_RESPAWN_MS);
    };

    void run();
    return () => {
      stopped = true;
      try {
        proc?.kill();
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
    const proc = Bun.spawn(["media-control", verb], { stdout: "ignore", stderr: "ignore" });
    await proc.exited;
  },
};
