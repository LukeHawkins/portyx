import { beforeEach, expect, test } from "bun:test";
import type { DaemonEvent, NowPlayingState } from "@shared";
import { EventBus } from "./event-bus";
import type { NowPlayingArtwork, NowPlayingProbes, NowPlayingRaw } from "./nowplaying";
import { NowPlayingMonitor } from "./nowplaying-monitor";

let bus: EventBus;
let events: DaemonEvent[];

beforeEach(() => {
  bus = new EventBus();
  events = [];
  bus.subscribe((e) => events.push(e));
});

/** Let a coalesced stream ingest (coalesceMs: 0) and its async artwork settle. */
const flush = () => new Promise<void>((r) => setTimeout(r, 5));

/**
 * A scriptable fake native surface — no `media-control`, no spawn. `emit` plays
 * the role of the live stream; `seed` backs the one-shot `read()` used at start.
 */
function fakeProbes(opts: {
  seed?: () => NowPlayingRaw | null;
  artwork?: () => NowPlayingArtwork | null;
  onControl?: (cmd: string) => void;
  onArtwork?: () => void;
}): NowPlayingProbes & { emit: (raw: NowPlayingRaw | null) => void; subscribed: () => boolean } {
  let cb: ((raw: NowPlayingRaw | null) => void) | null = null;
  return {
    stream: (onState) => {
      cb = onState;
      return () => {
        cb = null;
      };
    },
    read: async () => opts.seed?.() ?? null,
    artwork: async () => {
      opts.onArtwork?.();
      return opts.artwork?.() ?? null;
    },
    control: async (cmd) => opts.onControl?.(cmd),
    emit: (raw) => cb?.(raw),
    subscribed: () => cb !== null,
  };
}

function lastTrack(): NowPlayingState["track"] {
  return (events.at(-1)?.data as NowPlayingState).track;
}

test("nothing playing resolves to a null track without a spurious push", async () => {
  // The initial state is already null, so an idle seed matches and never pushes —
  // the SSE connect snapshot carries the empty state instead (mirrors ServiceMonitor).
  const monitor = new NowPlayingMonitor(bus, { probes: fakeProbes({ seed: () => null }) });
  await monitor.refresh();
  expect(monitor.state.track).toBeNull();
  expect(events).toHaveLength(0);
});

test("a track stopping pushes a null-track update", async () => {
  let raw: NowPlayingRaw | null = { title: "Song", playing: true };
  const monitor = new NowPlayingMonitor(bus, { probes: fakeProbes({ seed: () => raw }) });
  await monitor.refresh();
  expect(events).toHaveLength(1);

  raw = null; // playback stopped
  await monitor.refresh();
  expect(events).toHaveLength(2);
  expect((events[1].data as NowPlayingState).track).toBeNull();
});

test("maps a playing track and attaches a cache-busted artwork URL", async () => {
  const monitor = new NowPlayingMonitor(bus, {
    probes: fakeProbes({
      seed: () => ({
        title: "Song",
        artist: "Band",
        duration: 200,
        elapsed: 30,
        elapsedAt: 1_700_000_000_000,
        playing: true,
      }),
      artwork: () => ({ data: new Uint8Array([1, 2, 3]), contentType: "image/png" }),
    }),
  });
  const { track } = await monitor.refresh();
  expect(track).toMatchObject({
    title: "Song",
    artist: "Band",
    duration: 200,
    elapsed: 30,
    elapsedAt: 1_700_000_000_000,
    playing: true,
  });
  expect(track?.artworkUrl).toMatch(/^\/api\/nowplaying\/artwork\?v=[0-9a-f]+$/);
  expect(monitor.artwork?.contentType).toBe("image/png");
});

test("a position change (e.g. a seek) pushes a fresh anchor", async () => {
  // Under streaming, a position change is a discrete event the client must see to
  // re-anchor the bar — so unlike the old poll model, it does publish.
  let pos = { elapsed: 10, elapsedAt: 1_000 };
  const monitor = new NowPlayingMonitor(bus, {
    probes: fakeProbes({ seed: () => ({ title: "Song", playing: true, ...pos }) }),
  });
  await monitor.refresh();
  expect(events).toHaveLength(1);

  pos = { elapsed: 95, elapsedAt: 2_000 }; // scrubbed forward
  await monitor.refresh();
  expect(events).toHaveLength(2);
  expect(lastTrack()?.elapsed).toBe(95);
});

test("a play/pause change pushes exactly one update", async () => {
  let playing = true;
  const monitor = new NowPlayingMonitor(bus, {
    probes: fakeProbes({ seed: () => ({ title: "Song", playing }) }),
  });
  await monitor.refresh();
  expect(events).toHaveLength(1);

  playing = false;
  await monitor.refresh();
  expect(events).toHaveLength(2);
  expect(lastTrack()?.playing).toBe(false);
});

test("artwork is fetched once per track and re-fetched when the track changes", async () => {
  let title = "First";
  let artworkCalls = 0;
  const monitor = new NowPlayingMonitor(bus, {
    probes: fakeProbes({
      seed: () => ({ title, playing: true }),
      artwork: () => ({ data: new Uint8Array([title.length]), contentType: "image/jpeg" }),
      onArtwork: () => {
        artworkCalls++;
      },
    }),
  });

  await monitor.refresh();
  await monitor.refresh();
  expect(artworkCalls).toBe(1); // same track → no re-fetch

  title = "Second";
  await monitor.refresh();
  expect(artworkCalls).toBe(2); // new track → re-fetched
});

test("control passes the verb through and returns without blocking", async () => {
  const issued: string[] = [];
  const monitor = new NowPlayingMonitor(bus, {
    probes: fakeProbes({ onControl: (cmd) => issued.push(cmd) }),
  });
  // No refresh, no busy-loop — the verb is sent and we return; the stream reports
  // the new state. (The old engine re-polled `media-control get` for up to ~6 s.)
  await monitor.control("togglePlayPause");
  expect(issued).toEqual(["togglePlayPause"]);
});

test("start() subscribes to the stream and stream events publish updates", async () => {
  const probes = fakeProbes({
    seed: () => null,
    artwork: () => ({ data: new Uint8Array([9]), contentType: "image/png" }),
  });
  const monitor = new NowPlayingMonitor(bus, { probes, coalesceMs: 0 });
  monitor.start();
  expect(probes.subscribed()).toBe(true);
  await flush(); // let the seed settle (null → no push)
  expect(events).toHaveLength(0);

  probes.emit({ title: "Streamed", artist: "Live", playing: true, elapsed: 5, elapsedAt: 42 });
  await flush();
  expect(lastTrack()).toMatchObject({ title: "Streamed", playing: true, elapsed: 5 });

  monitor.stop();
  expect(probes.subscribed()).toBe(false);
  expect(monitor.active).toBe(false);
});

test("a burst of stream events coalesces into the latest state", async () => {
  // Models `media-control`'s play/pause pair: a bare `playing` flip, then the
  // fresh position. Within the coalescing window only the final state publishes.
  const probes = fakeProbes({ seed: () => null });
  const monitor = new NowPlayingMonitor(bus, { probes, coalesceMs: 20 });
  monitor.start();
  await flush();
  monitor.start(); // idempotent — no second subscription/seed

  probes.emit({ title: "T", playing: true, elapsed: 0, elapsedAt: 1 });
  probes.emit({ title: "T", playing: true, elapsed: 30, elapsedAt: 2 });
  await new Promise<void>((r) => setTimeout(r, 40));
  // The two emits collapse to a single publish with the last position.
  expect(events).toHaveLength(1);
  expect(lastTrack()).toMatchObject({ title: "T", playing: true, elapsed: 30 });
  monitor.stop();
});

test("available is true by default and false when the stream reports it missing", async () => {
  let report: (a: boolean) => void = () => {};
  const probes = fakeProbes({});
  const monitor = new NowPlayingMonitor(bus, {
    probes: {
      ...probes,
      stream: (onState, onAvailable) => {
        report = onAvailable ?? (() => {});
        return probes.stream(onState);
      },
    },
    coalesceMs: 0,
  });
  expect(monitor.state.available).toBe(true);
  monitor.start();
  report(false);
  expect(monitor.state.available).toBe(false);
  expect((events.at(-1)?.data as NowPlayingState).available).toBe(false);
  // A later idle ingest keeps the flag.
  await monitor.refresh();
  expect(monitor.state.available).toBe(false);
  report(true);
  expect(monitor.state.available).toBe(true);
  monitor.stop();
});
