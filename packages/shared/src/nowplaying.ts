/**
 * Now Playing contract. The daemon reads macOS media state via `nowplaying-cli`
 * (parsed defensively — its output is loose and can be empty) and pushes the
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
  /** Playback position in seconds at the moment this snapshot was published. */
  elapsed?: number;
}

/** The Now Playing snapshot — the `/api/nowplaying` body and the SSE `nowplaying` payload. */
export interface NowPlayingState {
  /** The current track, or `null` when nothing is playing / no media app is active. */
  track: NowPlayingTrack | null;
}

/** Transport verbs the daemon will pass through to `nowplaying-cli`. */
export const NOW_PLAYING_COMMANDS = [
  "play",
  "pause",
  "togglePlayPause",
  "next",
  "previous",
] as const;

export type NowPlayingCommand = (typeof NOW_PLAYING_COMMANDS)[number];
