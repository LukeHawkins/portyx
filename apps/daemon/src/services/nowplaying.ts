import { NOW_PLAYING_COMMANDS, type NowPlayingCommand } from "@shared";

/**
 * The daemon's native Now Playing primitives: read current media state and
 * artwork from `media-control`, and pass transport commands through to it
 * (CLAUDE.md: the daemon is the only native surface). We use `media-control`
 * rather than `nowplaying-cli` because macOS 15.4 added entitlement checks to
 * the private MediaRemote framework that lock unentitled CLIs out — `get`
 * returns nothing on 15.4+. `media-control` reaches MediaRemote through an
 * entitled system binary, so it keeps working (incl. browser media like
 * YouTube Music). Its output is a single JSON object, but it can still be empty
 * (`{}`) or absent when nothing is playing, so parsing stays defensive and
 * lives apart from the shell-outs to stay testable without the binary.
 */

/** Raw media state read from `media-control`, normalised. Position fields are seconds. */
export interface NowPlayingRaw {
  title: string;
  artist?: string;
  album?: string;
  /** Total track length in seconds, when reported. */
  duration?: number;
  /** Playback position in seconds, when reported. */
  elapsed?: number;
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
  /** Current media state, or `null` when nothing is playing. */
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
 * Parse the stdout of `media-control get` (a single JSON object) into normalised
 * state — or `null` when nothing meaningful is playing (no title, or an empty
 * `{}`). Pure: the shell-out lives in `defaultProbes.read`, so the loose parsing
 * stays testable without the binary.
 */
export function parseNowPlaying(stdout: string): NowPlayingRaw | null {
  const payload = parsePayload(stdout);
  if (payload === null) return null;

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
  if (elapsed !== undefined && elapsed >= 0) raw.elapsed = elapsed;
  return raw;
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
