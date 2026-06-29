import { NOW_PLAYING_COMMANDS, type NowPlayingCommand } from "@shared";

/**
 * The daemon's native Now Playing primitives: read current media state and
 * artwork from `nowplaying-cli`, and pass transport commands through to it
 * (CLAUDE.md: the daemon is the only native surface). `nowplaying-cli`'s output
 * is undocumented and loose — it prints the literal `null` for absent fields and
 * can return nothing at all when no media is active — so the parsing here is
 * deliberately defensive and lives apart from the shell-outs to stay testable
 * without the binary (mirrors `port-probe.ts`).
 */

/** Raw media state read from `nowplaying-cli`, normalised. Position fields are seconds. */
export interface NowPlayingRaw {
  title: string;
  artist?: string;
  album?: string;
  /** Total track length in seconds, when reported. */
  duration?: number;
  /** Playback position in seconds, when reported. */
  elapsed?: number;
  /** Whether playback is advancing (playbackRate > 0). */
  playing: boolean;
}

/** Artwork bytes plus the MIME type to serve them as. */
export interface NowPlayingArtwork {
  data: Uint8Array;
  contentType: string;
}

/**
 * The native surface the monitor depends on. Defaulted to the real
 * `nowplaying-cli`-backed implementation below; tests inject fakes so the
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

/** Properties requested from `nowplaying-cli get`, in the order they're parsed. */
const GET_FIELDS = ["title", "artist", "album", "duration", "elapsedTime", "playbackRate"] as const;

/** Thrown when a transport command isn't one we recognise; mapped to a 400 at the route. */
export class NowPlayingError extends Error {}

/** A `nowplaying-cli` field is "absent" when blank or the literal string `null`. */
function field(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed !== "null" ? trimmed : undefined;
}

/** Parse a numeric field; ignore anything non-finite (e.g. `null`, garbage). */
function numberField(value: string | undefined): number | undefined {
  const raw = field(value);
  if (raw === undefined) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Parse the stdout of `nowplaying-cli get title artist album duration
 * elapsedTime playbackRate` (one value per line, in that order) into normalised
 * state — or `null` when nothing meaningful is playing (no title). Pure: the
 * shell-out lives in `defaultProbes.read`, so the loose parsing stays testable.
 */
export function parseNowPlaying(stdout: string): NowPlayingRaw | null {
  const lines = stdout.split("\n");
  const title = field(lines[GET_FIELDS.indexOf("title")]);
  // No title means no track the dashboard can show — treat as nothing playing.
  if (title === undefined) return null;

  const rate = numberField(lines[GET_FIELDS.indexOf("playbackRate")]);
  const raw: NowPlayingRaw = {
    title,
    // Absent playbackRate is ambiguous; default to not-playing so the play
    // button (not pause) is offered rather than implying motion we can't confirm.
    playing: rate !== undefined && rate > 0,
  };
  const artist = field(lines[GET_FIELDS.indexOf("artist")]);
  if (artist) raw.artist = artist;
  const album = field(lines[GET_FIELDS.indexOf("album")]);
  if (album) raw.album = album;
  const duration = numberField(lines[GET_FIELDS.indexOf("duration")]);
  if (duration !== undefined && duration > 0) raw.duration = duration;
  const elapsed = numberField(lines[GET_FIELDS.indexOf("elapsedTime")]);
  if (elapsed !== undefined && elapsed >= 0) raw.elapsed = elapsed;
  return raw;
}

/**
 * Parse the stdout of `nowplaying-cli get artworkData artworkMIMEType` (base64
 * bytes on the first line, MIME type on the second) into artwork, or `null`
 * when there's none. Pure, like `parseNowPlaying`.
 */
export function parseArtwork(stdout: string): NowPlayingArtwork | null {
  const lines = stdout.split("\n");
  const base64 = field(lines[0]);
  if (base64 === undefined) return null;
  let data: Buffer;
  try {
    data = Buffer.from(base64, "base64");
  } catch {
    return null;
  }
  if (data.length === 0) return null;
  return { data, contentType: field(lines[1]) ?? "image/jpeg" };
}

/** Run `nowplaying-cli get …`, returning stdout, or `null` if it can't be spawned. */
async function runGet(fields: readonly string[]): Promise<string | null> {
  try {
    const proc = Bun.spawn(["nowplaying-cli", "get", ...fields], {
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

/** The real `nowplaying-cli`-backed surface used by the running daemon. */
export const defaultProbes: NowPlayingProbes = {
  async read() {
    const stdout = await runGet(GET_FIELDS);
    return stdout === null ? null : parseNowPlaying(stdout);
  },
  async artwork() {
    const stdout = await runGet(["artworkData", "artworkMIMEType"]);
    return stdout === null ? null : parseArtwork(stdout);
  },
  async control(command) {
    // Untrusted input from the route: only ever spawn a known verb.
    if (!NOW_PLAYING_COMMANDS.includes(command)) {
      throw new NowPlayingError(`unknown command: ${command}`);
    }
    const proc = Bun.spawn(["nowplaying-cli", command], { stdout: "ignore", stderr: "ignore" });
    await proc.exited;
  },
};
