import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DaemonEvent, NowPlayingState } from "@shared";
import { ConfigStore } from "./config-store";
import { EventBus } from "./event-bus";
import type { NowPlayingArtwork, NowPlayingProbes, NowPlayingRaw } from "./nowplaying";
import { NowPlayingMonitor } from "./nowplaying-monitor";

let dir: string;
let store: ConfigStore;
let bus: EventBus;
let events: DaemonEvent[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-np-"));
  store = new ConfigStore(dir);
  bus = new EventBus();
  events = [];
  bus.subscribe((e) => events.push(e));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** A scriptable fake native surface — no `nowplaying-cli`, no spawn. */
function fakeProbes(opts: {
  state?: () => NowPlayingRaw | null;
  artwork?: () => NowPlayingArtwork | null;
  onControl?: (cmd: string) => void;
  onArtwork?: () => void;
}): NowPlayingProbes {
  return {
    read: async () => opts.state?.() ?? null,
    artwork: async () => {
      opts.onArtwork?.();
      return opts.artwork?.() ?? null;
    },
    control: async (cmd) => opts.onControl?.(cmd),
  };
}

function lastTrack(): NowPlayingState["track"] {
  return (events.at(-1)?.data as NowPlayingState).track;
}

test("nothing playing resolves to a null track without a spurious push", async () => {
  // The initial state is already null, so an idle start matches and never pushes —
  // the SSE connect snapshot carries the empty state instead (mirrors ServiceMonitor).
  const monitor = new NowPlayingMonitor(store, bus, { probes: fakeProbes({ state: () => null }) });
  await monitor.refresh();
  expect(monitor.state.track).toBeNull();
  expect(events).toHaveLength(0);
});

test("a track stopping pushes a null-track update", async () => {
  let raw: NowPlayingRaw | null = { title: "Song", playing: true };
  const monitor = new NowPlayingMonitor(store, bus, { probes: fakeProbes({ state: () => raw }) });
  await monitor.refresh();
  expect(events).toHaveLength(1);

  raw = null; // playback stopped
  await monitor.refresh();
  expect(events).toHaveLength(2);
  expect((events[1].data as NowPlayingState).track).toBeNull();
});

test("maps a playing track and attaches a cache-busted artwork URL", async () => {
  const monitor = new NowPlayingMonitor(store, bus, {
    probes: fakeProbes({
      state: () => ({ title: "Song", artist: "Band", duration: 200, elapsed: 30, playing: true }),
      artwork: () => ({ data: new Uint8Array([1, 2, 3]), contentType: "image/png" }),
    }),
  });
  const { track } = await monitor.refresh();
  expect(track).toMatchObject({ title: "Song", artist: "Band", duration: 200, playing: true });
  expect(track?.artworkUrl).toMatch(/^\/api\/nowplaying\/artwork\?v=[0-9a-f]+$/);
  expect(monitor.artwork?.contentType).toBe("image/png");
});

test("the moving elapsed position alone does not trigger a new push", async () => {
  let elapsed = 10;
  const monitor = new NowPlayingMonitor(store, bus, {
    probes: fakeProbes({ state: () => ({ title: "Song", elapsed, playing: true }) }),
  });
  await monitor.refresh();
  expect(events).toHaveLength(1);

  elapsed = 11; // only the position advanced
  await monitor.refresh();
  expect(events).toHaveLength(1); // no new push
  // …but the snapshot (for a fresh GET) still reflects the new position.
  expect(monitor.state.track?.elapsed).toBe(11);
});

test("a play/pause change pushes exactly one update", async () => {
  let playing = true;
  const monitor = new NowPlayingMonitor(store, bus, {
    probes: fakeProbes({ state: () => ({ title: "Song", playing }) }),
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
  const monitor = new NowPlayingMonitor(store, bus, {
    probes: fakeProbes({
      state: () => ({ title, playing: true }),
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

test("control issues the command then refreshes so the new state pushes", async () => {
  let playing = false;
  const issued: string[] = [];
  const monitor = new NowPlayingMonitor(store, bus, {
    probes: fakeProbes({
      state: () => ({ title: "Song", playing }),
      onControl: (cmd) => {
        issued.push(cmd);
        if (cmd === "play") playing = true;
      },
    }),
  });
  await monitor.refresh();
  events.length = 0;

  await monitor.control("play");
  expect(issued).toEqual(["play"]);
  expect(lastTrack()?.playing).toBe(true);
});
