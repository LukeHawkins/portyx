import type { NowPlayingCommand, NowPlayingState, NowPlayingTrack } from "@shared";
import type { EventBus } from "./event-bus";
import {
  defaultProbes,
  type NowPlayingArtwork,
  type NowPlayingProbes,
  type NowPlayingRaw,
} from "./nowplaying";

/**
 * How long to wait for a burst of stream events to settle before publishing.
 * `media-control` reports a play/pause as two events ~ms apart (the `playing`
 * flip, then a fresh `elapsedTime`/`timestamp`); coalescing collapses them into
 * one push carrying the correct position, and likewise smooths track-change
 * bursts. Imperceptible (the play button is optimistic anyway).
 */
const COALESCE_MS = 150;

export interface NowPlayingMonitorOptions {
  /** Native surface — defaulted to the real `media-control` one; tests inject fakes. */
  probes?: NowPlayingProbes;
  /** Stream-event coalescing window (ms). Tests set 0 to flush promptly. */
  coalesceMs?: number;
}

/**
 * The Now Playing engine — the media analogue of `ServiceMonitor`, but **push,
 * not poll**. `start()` subscribes to `media-control stream`, a long-lived
 * process that emits an event only when the track, play state, or position
 * actually changes — so there's no per-second traffic and the daemon idles near
 * zero. Each event is folded into `state` and published over SSE when a
 * significant field changes; because position changes are now discrete events
 * (a seek, or the fresh `elapsedTime` that accompanies play/pause) rather than a
 * value the daemon samples on a clock, the position anchor (`elapsed` +
 * `elapsedAt`) *is* part of the change check — the client interpolates the bar
 * forward from that anchor between events. Events are coalesced over a short
 * window so the two-event play/pause burst publishes once with the right
 * position. Artwork bytes are fetched once per track (a separate `media-control
 * get`) and held in memory for `/artwork` to serve, cache-busted by a content
 * hash. A one-shot `read()` seeds `state` at `start()` so a GET / SSE-connect
 * snapshot has data before the first stream event. Constructed inert; `start()`
 * begins streaming, `stop()` ends it (idle gating — see ARCHITECTURE.md).
 */
export class NowPlayingMonitor {
  private readonly bus: EventBus;
  private readonly probes: NowPlayingProbes;
  private readonly coalesceMs: number;

  private snapshot: NowPlayingState = { track: null, available: true };
  /** False once `media-control` is missing or keeps failing to start. */
  private available = true;
  /** What changed-detection compares — every significant field, incl. the position anchor. */
  private signature = "";
  /** The current track's identity (title/artist/album), to know when to re-fetch art. */
  private artworkIdentity: string | null = null;
  /** The current artwork bytes + a content hash for the cache-busting URL. */
  private currentArtwork: (NowPlayingArtwork & { hash: string }) | null = null;

  /** Unsubscribe from the live stream while running; `null` when stopped. */
  private stopStream: (() => void) | null = null;
  /** Coalescing timer + the latest stream state awaiting publish. */
  private coalesceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingRaw: NowPlayingRaw | null = null;
  private hasPending = false;

  constructor(bus: EventBus, options: NowPlayingMonitorOptions = {}) {
    this.bus = bus;
    this.probes = options.probes ?? defaultProbes;
    this.coalesceMs = options.coalesceMs ?? COALESCE_MS;
  }

  /** The latest snapshot — what a freshly-connected SSE client / GET is given. */
  get state(): NowPlayingState {
    return this.snapshot;
  }

  /** The current artwork bytes for the `/artwork` route to serve, or `null`. */
  get artwork(): NowPlayingArtwork | null {
    return this.currentArtwork;
  }

  /** Whether the stream subscription is live (handy for gating / diagnostics). */
  get active(): boolean {
    return this.stopStream !== null;
  }

  /** Begin streaming live state. Idempotent. Seeds an immediate snapshot first. */
  start(): void {
    if (this.stopStream) return;
    // Reset so the first state after a (re)start always publishes — without this a
    // same-track resume would match the signature and leave the client on a stale
    // position from the on-connect snapshot.
    this.signature = "";
    // Seed synchronously-ish so a GET / SSE-connect before the first stream event
    // still carries the current track; failures are swallowed (never crash start).
    void this.refresh().catch(() => {});
    this.stopStream = this.probes.stream(
      (raw) => this.onStreamState(raw),
      (available) => this.setAvailable(available),
    );
  }

  /** Stop streaming and release the coalescing timer so nothing outlives the monitor. */
  stop(): void {
    this.stopStream?.();
    this.stopStream = null;
    if (this.coalesceTimer) {
      clearTimeout(this.coalesceTimer);
      this.coalesceTimer = null;
    }
    this.hasPending = false;
  }

  /**
   * Read the current state once and ingest it. Used to seed at `start()` and by
   * tests to drive the engine without a real stream. The live path is the stream.
   */
  async refresh(): Promise<NowPlayingState> {
    return this.ingest(await this.probes.read());
  }

  /**
   * Run a transport command and return immediately — fire-and-forget. The live
   * stream pushes the resulting state (a play/pause within ms; a next/previous
   * track-change once macOS loads it), so there's no blocking re-poll to lock the
   * UI. (The old polling engine had to re-`get` up to ~6 s after every press.)
   */
  async control(command: NowPlayingCommand): Promise<void> {
    await this.probes.control(command);
  }

  /** Record whether `media-control` works, and publish when that changes. */
  private setAvailable(available: boolean): void {
    if (available === this.available) return;
    this.available = available;
    this.snapshot = { ...this.snapshot, available };
    this.bus.publish({ type: "nowplaying", data: this.snapshot });
  }

  /** Buffer the latest stream state and (re)arm the coalescing timer. */
  private onStreamState(raw: NowPlayingRaw | null): void {
    this.pendingRaw = raw;
    this.hasPending = true;
    if (this.coalesceTimer) clearTimeout(this.coalesceTimer);
    this.coalesceTimer = setTimeout(() => {
      this.coalesceTimer = null;
      if (!this.hasPending) return;
      this.hasPending = false;
      void this.ingest(this.pendingRaw).catch(() => {});
    }, this.coalesceMs);
  }

  /**
   * Fold one resolved state into the snapshot: build the view track (fetching
   * artwork on a track change), refresh `state`, and publish a `nowplaying` event
   * when a significant field changes.
   */
  private async ingest(raw: NowPlayingRaw | null): Promise<NowPlayingState> {
    const track: NowPlayingTrack | null = raw ? await this.toTrack(raw) : null;
    this.snapshot = { track, available: this.available };

    const signature = track
      ? JSON.stringify({
          available: this.available,
          title: track.title,
          artist: track.artist,
          album: track.album,
          playing: track.playing,
          duration: track.duration,
          elapsed: track.elapsed,
          elapsedAt: track.elapsedAt,
          artworkUrl: track.artworkUrl,
        })
      : this.available
        ? ""
        : "unavailable";
    if (signature !== this.signature) {
      this.signature = signature;
      this.bus.publish({ type: "nowplaying", data: this.snapshot });
    }
    return this.snapshot;
  }

  /** Build the view track, fetching artwork only when the track identity changed. */
  private async toTrack(raw: NowPlayingRaw): Promise<NowPlayingTrack> {
    const identity = `${raw.title} ${raw.artist ?? ""} ${raw.album ?? ""}`;
    if (identity !== this.artworkIdentity) {
      this.artworkIdentity = identity;
      const art = await this.probes.artwork();
      this.currentArtwork = art ? { ...art, hash: Bun.hash(art.data).toString(16) } : null;
    }

    const track: NowPlayingTrack = { title: raw.title, playing: raw.playing };
    if (raw.artist) track.artist = raw.artist;
    if (raw.album) track.album = raw.album;
    if (raw.duration !== undefined) track.duration = raw.duration;
    if (raw.elapsed !== undefined) track.elapsed = raw.elapsed;
    if (raw.elapsedAt !== undefined) track.elapsedAt = raw.elapsedAt;
    if (this.currentArtwork)
      track.artworkUrl = `/api/nowplaying/artwork?v=${this.currentArtwork.hash}`;
    return track;
  }
}
