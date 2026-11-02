import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import type { NowPlayingArtwork, NowPlayingProbes, NowPlayingRaw } from "@daemon/services";
import { ConfigStore, EventBus, NowPlayingMonitor } from "@daemon/services";
import type { NowPlayingState } from "@shared";
import type { Hono } from "hono";
import { nowPlayingRoutes } from "./nowplaying";

let dir: string;
let app: Hono;
let issued: string[];
let raw: NowPlayingRaw | null;
let art: NowPlayingArtwork | null;

function probes(): NowPlayingProbes {
  return {
    // The routes read the seeded snapshot; the live stream is irrelevant here.
    stream: () => () => {},
    read: async () => raw,
    artwork: async () => art,
    control: async (cmd) => {
      issued.push(cmd);
    },
  };
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-np-route-"));
  const store = new ConfigStore(dir);
  const bus = new EventBus();
  issued = [];
  raw = { title: "Song", artist: "Band", duration: 200, elapsed: 12, playing: true };
  art = { data: new Uint8Array([1, 2, 3, 4]), contentType: "image/png" };
  const nowPlaying = new NowPlayingMonitor(bus, { probes: probes() });
  await nowPlaying.refresh(); // seed the snapshot the routes read
  app = createApp(store, bus, { nowPlaying });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("GET /api/nowplaying returns the current track", async () => {
  const res = await app.request("/api/nowplaying");
  expect(res.status).toBe(200);
  const { track } = (await res.json()) as NowPlayingState;
  expect(track).toMatchObject({ title: "Song", artist: "Band", playing: true });
});

test("GET /api/nowplaying/artwork serves the bytes with their content-type", async () => {
  const res = await app.request("/api/nowplaying/artwork");
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("image/png");
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
});

test("GET /api/nowplaying/artwork 404s when there's no artwork", async () => {
  // Rebuild with no artwork from the start.
  const store = new ConfigStore(dir);
  const bus = new EventBus();
  art = null;
  const nowPlaying = new NowPlayingMonitor(bus, { probes: probes() });
  await nowPlaying.refresh();
  const bare = createApp(store, bus, { nowPlaying });
  expect((await bare.request("/api/nowplaying/artwork")).status).toBe(404);
});

test("POST /control passes a valid command through to the probe", async () => {
  const res = await app.request("/api/nowplaying/control", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ command: "togglePlayPause" }),
  });
  expect(res.status).toBe(200);
  expect(issued).toEqual(["togglePlayPause"]);
});

test("POST /control rejects an unknown command without spawning anything", async () => {
  const res = await app.request("/api/nowplaying/control", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ command: "selfDestruct" }),
  });
  expect(res.status).toBe(400);
  expect(((await res.json()) as { code: string }).code).toBe("validation_failed");
  expect(issued).toEqual([]);
});

test("POST /control rejects a malformed body", async () => {
  const res = await app.request("/api/nowplaying/control", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{ not json",
  });
  expect(res.status).toBe(400);
  expect(((await res.json()) as { code: string }).code).toBe("bad_request");
});

test("artwork is served with nosniff and a sandboxing CSP", async () => {
  // The route alone: app-wide middleware may add its own security headers.
  const bus = new EventBus();
  const nowPlaying = new NowPlayingMonitor(bus, { probes: probes() });
  await nowPlaying.refresh();
  const res = await nowPlayingRoutes(nowPlaying).request("/artwork");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
});

test("artwork with a type outside the image allow-list is not served", async () => {
  const cases: Array<[string, number]> = [
    ["image/svg+xml", 404],
    ["text/html", 404],
    ["application/octet-stream", 404],
    ["image/jpeg", 200],
    ["image/png", 200],
    ["image/webp", 200],
    ["image/gif", 200],
  ];
  for (const [contentType, status] of cases) {
    const store = new ConfigStore(dir);
    const bus = new EventBus();
    art = { data: new Uint8Array([1, 2]), contentType };
    const nowPlaying = new NowPlayingMonitor(bus, { probes: probes() });
    await nowPlaying.refresh();
    const res = await createApp(store, bus, { nowPlaying }).request("/api/nowplaying/artwork");
    expect(res.status).toBe(status);
  }
});
