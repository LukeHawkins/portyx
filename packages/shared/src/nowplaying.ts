/**
 * Now Playing contract. The daemon reads macOS media state via `media-control`
 * (parsed defensively — its JSON can be empty when idle) and pushes the
 * current track to the SPA over SSE, the same way services/shortcuts flow. The
 * browser never reads or controls media itself; transport commands are a POST
 * back to the daemon (see ARCHITECTURE.md).
 */

/** The current track as the dashboard renders it. Position fields are seconds. */
export interface NowPlayingTrack {
  /** Track title — always present (a track with no title is treated as nothing playing). */
  title: string;
  artist?: string;
  album?: string;
  /** Same-origin daemon URL serving the current artwork, cache-busted per track. */
  artworkUrl?: string;
  /** Whether playback is currently advancing (vs paused). */
  playing: boolean;
  /** Total track length in seconds, when known. */
  duration?: number;
  /** Playback position in seconds *as measured at* `elapsedAt`. */
  elapsed?: number;
  /**
   * Epoch ms (system clock) when `elapsed` was sampled — `media-control`'s
   * `timestamp`. The client computes the live position as
   * `elapsed + (Date.now() - elapsedAt)/1000` while playing, so the bar stays
   * correct regardless of SSE/render delay. Absent when no timestamp was
   * reported, in which case the client anchors at receipt time instead.
   */
  elapsedAt?: number;
}

/** The Now Playing snapshot — the `/api/nowplaying` body and the SSE `nowplaying` payload. */
export interface NowPlayingState {
  /** The current track, or `null` when nothing is playing / no media app is active. */
  track: NowPlayingTrack | null;
  /**
   * False when `media-control` is not installed or cannot run, so the tile can show
   * a setup hint instead of "Nothing playing". The daemon always sets it.
   */
  available?: boolean;
}

/** Transport verbs the daemon will pass through to `media-control`. */
export const NOW_PLAYING_COMMANDS = [
  "play",
  "pause",
  "togglePlayPause",
  "next",
  "previous",
] as const;

export type NowPlayingCommand = (typeof NOW_PLAYING_COMMANDS)[number];
