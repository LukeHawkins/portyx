import { expect, test } from "bun:test";
import {
  applyStreamLine,
  defaultProbes,
  NowPlayingError,
  parseArtwork,
  parseNowPlaying,
  respawnDelay,
  runCommand,
  STREAM_RESPAWN_MAX_MS,
  splitLines,
} from "./nowplaying";

/** Build a `media-control get` JSON payload from a partial set of fields. */
function payload(fields: Record<string, unknown>): string {
  return JSON.stringify(fields);
}

test("parses a full playing track", () => {
  const stdout = payload({
    title: "Mr. Brightside",
    artist: "The Killers",
    album: "Hot Fuss",
    duration: 222.546,
    elapsedTime: 63.2,
    playbackRate: 1,
    playing: true,
  });
  expect(parseNowPlaying(stdout)).toEqual({
    title: "Mr. Brightside",
    artist: "The Killers",
    album: "Hot Fuss",
    duration: 222.546,
    elapsed: 63.2,
    playing: true,
  });
});

test("a non-numeric position field is dropped, not crashed on", () => {
  const stdout = payload({ title: "Track", elapsedTime: "NaNsense", playing: true });
  expect(parseNowPlaying(stdout)?.elapsed).toBeUndefined();
});

test("the position timestamp is carried through as epoch-ms elapsedAt", () => {
  const stdout = payload({
    title: "Track",
    elapsedTime: 63.2,
    timestamp: "2026-06-30T17:33:33Z",
    playing: true,
  });
  expect(parseNowPlaying(stdout)).toMatchObject({
    elapsed: 63.2,
    elapsedAt: Date.parse("2026-06-30T17:33:33Z"),
  });
});

test("an invalid timestamp leaves elapsedAt unset (client anchors at receipt)", () => {
  const stdout = payload({
    title: "Track",
    elapsedTime: 10,
    timestamp: "not-a-date",
    playing: true,
  });
  const raw = parseNowPlaying(stdout);
  expect(raw?.elapsed).toBe(10);
  expect(raw?.elapsedAt).toBeUndefined();
});

test("the explicit playing:false flag means paused", () => {
  const stdout = payload({ title: "Track", playbackRate: 1, playing: false });
  expect(parseNowPlaying(stdout)?.playing).toBe(false);
});

test("missing playing flag falls back to playbackRate (0 means paused)", () => {
  const stdout = payload({ title: "Track", playbackRate: 0 });
  expect(parseNowPlaying(stdout)?.playing).toBe(false);
});

test("missing playing flag falls back to playbackRate (>0 means playing)", () => {
  const stdout = payload({ title: "Track", playbackRate: 1 });
  expect(parseNowPlaying(stdout)?.playing).toBe(true);
});

test("nothing playing: empty output is null", () => {
  expect(parseNowPlaying("")).toBeNull();
});

test("nothing playing: an empty JSON object is null", () => {
  expect(parseNowPlaying("{}")).toBeNull();
});

test("malformed JSON is null, not a crash", () => {
  expect(parseNowPlaying("not json")).toBeNull();
});

test('blank string fields (media-control emits "") drop the optional fields', () => {
  const stdout = payload({ title: "Podcast Episode 12", artist: "", album: "", playing: true });
  expect(parseNowPlaying(stdout)).toEqual({ title: "Podcast Episode 12", playing: true });
});

test("missing playback info defaults to not playing", () => {
  const stdout = payload({ title: "Track", artist: "Artist" });
  expect(parseNowPlaying(stdout)).toEqual({ title: "Track", artist: "Artist", playing: false });
});

test("zero/negative durations are dropped (no progress bar)", () => {
  const stdout = payload({
    title: "Live Stream",
    artist: "Radio",
    duration: 0,
    elapsedTime: -1,
    playing: true,
  });
  const raw = parseNowPlaying(stdout);
  expect(raw?.duration).toBeUndefined();
  expect(raw?.elapsed).toBeUndefined();
});

test("parses base64 artwork with its MIME type", () => {
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const art = parseArtwork(
    payload({ artworkData: bytes.toString("base64"), artworkMimeType: "image/png" }),
  );
  expect(art?.contentType).toBe("image/png");
  expect(Buffer.from(art?.data ?? []).equals(bytes)).toBe(true);
});

test("artwork defaults the MIME type when absent", () => {
  const art = parseArtwork(payload({ artworkData: Buffer.from([1, 2, 3]).toString("base64") }));
  expect(art?.contentType).toBe("image/jpeg");
});

test("no artwork: missing/empty/malformed output is null", () => {
  expect(parseArtwork(payload({ title: "Song" }))).toBeNull(); // no artworkData key
  expect(parseArtwork("{}")).toBeNull();
  expect(parseArtwork("")).toBeNull();
  expect(parseArtwork("not json")).toBeNull();
});

test("the control allowlist rejects an unknown verb before spawning anything", () => {
  // Defence in depth alongside the route validation — never shell out a stray verb.
  expect(defaultProbes.control("rm -rf" as never)).rejects.toBeInstanceOf(NowPlayingError);
});

// --- media-control stream merging ---------------------------------------------

test("a diff:false line replaces accumulated stream state", () => {
  const acc = { title: "Old", playing: true };
  const next = applyStreamLine(
    acc,
    JSON.stringify({ type: "data", diff: false, payload: { title: "New", playing: false } }),
  );
  expect(parseNowPlaying(JSON.stringify(next))).toMatchObject({ title: "New", playing: false });
});

test("a diff:true line merges only the changed keys onto accumulated state", () => {
  let acc: Record<string, unknown> = {};
  acc = applyStreamLine(
    acc,
    JSON.stringify({
      type: "data",
      diff: false,
      payload: { title: "Song", artist: "Band", playing: false },
    }),
  );
  // A bare play flip — the position arrives in a later diff, like media-control does.
  acc = applyStreamLine(
    acc,
    JSON.stringify({ type: "data", diff: true, payload: { playing: true } }),
  );
  expect(acc).toMatchObject({ title: "Song", artist: "Band", playing: true });
  acc = applyStreamLine(
    acc,
    JSON.stringify({
      type: "data",
      diff: true,
      payload: { elapsedTime: 12, timestamp: "2026-06-30T18:03:31Z" },
    }),
  );
  expect(parseNowPlaying(JSON.stringify(acc))).toMatchObject({
    title: "Song",
    playing: true,
    elapsed: 12,
    elapsedAt: Date.parse("2026-06-30T18:03:31Z"),
  });
});

test("an empty diff:false payload clears the accumulated track", () => {
  let acc: Record<string, unknown> = { title: "Song", playing: true };
  acc = applyStreamLine(acc, JSON.stringify({ type: "data", diff: false, payload: {} }));
  expect(parseNowPlaying(JSON.stringify(acc))).toBeNull();
});

test("noise lines (blank, malformed, non-data) return the same accumulator reference", () => {
  const acc = { title: "Song", playing: true };
  expect(applyStreamLine(acc, "")).toBe(acc);
  expect(applyStreamLine(acc, "  ")).toBe(acc);
  expect(applyStreamLine(acc, "not json")).toBe(acc);
  expect(applyStreamLine(acc, JSON.stringify({ type: "ping" }))).toBe(acc);
  expect(applyStreamLine(acc, JSON.stringify({ type: "data" }))).toBe(acc); // no payload
});

test("respawnDelay doubles from 1 s and caps at 60 s", () => {
  expect([1, 2, 3, 4, 5, 6].map(respawnDelay)).toEqual([
    1_000, 2_000, 4_000, 8_000, 16_000, 32_000,
  ]);
  expect(respawnDelay(7)).toBe(STREAM_RESPAWN_MAX_MS);
  expect(respawnDelay(500)).toBe(60_000);
});

test("splitLines returns whole lines and keeps the partial tail", () => {
  expect(splitLines("a", "b\ncd\ne")).toEqual({ lines: ["ab", "cd"], rest: "e" });
});

test("splitLines drops an unterminated line over the cap", () => {
  expect(splitLines("", "x".repeat(50), 10)).toEqual({ lines: [], rest: "" });
  expect(splitLines("", `ok\n${"x".repeat(50)}`, 10)).toEqual({ lines: ["ok"], rest: "" });
});

test("runCommand kills a command that outlives its timeout and returns null", async () => {
  const started = Date.now();
  expect(await runCommand(["sleep", "5"], 150)).toBeNull();
  expect(Date.now() - started).toBeLessThan(2_000);
});

test("runCommand returns stdout for a command that finishes in time, null if missing", async () => {
  expect((await runCommand(["echo", "hi"], 2_000))?.trim()).toBe("hi");
  expect(await runCommand(["/nonexistent/binary-xyz"], 2_000)).toBeNull();
});

test("runCommand with maxBytes returns null and stops a command that prints more", async () => {
  const big = ["sh", "-c", "yes aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa | head -c 5000000"];
  expect(await runCommand(big, 5_000, true, 1_048_576)).toBeNull();
  expect(await runCommand(["echo", "hi"], 2_000, true, 1_048_576)).toBe("hi\n");
});

test("the real stream reports unavailable when media-control is missing (ENOENT)", async () => {
  const realPath = process.env.PATH;
  process.env.PATH = "/nonexistent-portyx-test-dir";
  const seen: boolean[] = [];
  const stop = defaultProbes.stream(
    () => {},
    (a) => seen.push(a),
  );
  try {
    for (let i = 0; i < 100 && seen.length === 0; i++) await Bun.sleep(20);
  } finally {
    stop();
    process.env.PATH = realPath;
  }
  expect(seen[0]).toBe(false);
});
