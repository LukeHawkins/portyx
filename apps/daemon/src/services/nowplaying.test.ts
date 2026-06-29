import { expect, test } from "bun:test";
import { defaultProbes, NowPlayingError, parseArtwork, parseNowPlaying } from "./nowplaying";

test("parses a full playing track", () => {
  const stdout = ["Mr. Brightside", "The Killers", "Hot Fuss", "222.546", "63.2", "1"].join("\n");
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
  const stdout = ["Track", "Artist", "Album", "222", "NaNsense", "1"].join("\n");
  expect(parseNowPlaying(stdout)?.elapsed).toBeUndefined();
});

test("playbackRate 0 means paused", () => {
  const stdout = ["Track", "Artist", "Album", "200", "10", "0"].join("\n");
  expect(parseNowPlaying(stdout)?.playing).toBe(false);
});

test("nothing playing: empty output is null", () => {
  expect(parseNowPlaying("")).toBeNull();
});

test("nothing playing: all-null fields is null", () => {
  const stdout = ["null", "null", "null", "null", "null", "null"].join("\n");
  expect(parseNowPlaying(stdout)).toBeNull();
});

test("a title with null artist/album drops the optional fields", () => {
  const stdout = ["Podcast Episode 12", "null", "null", "null", "null", "1"].join("\n");
  expect(parseNowPlaying(stdout)).toEqual({ title: "Podcast Episode 12", playing: true });
});

test("missing playbackRate defaults to not playing", () => {
  const stdout = ["Track", "Artist"].join("\n");
  expect(parseNowPlaying(stdout)).toEqual({ title: "Track", artist: "Artist", playing: false });
});

test("zero/negative durations are dropped (no progress bar)", () => {
  const stdout = ["Live Stream", "Radio", "null", "0", "-1", "1"].join("\n");
  const raw = parseNowPlaying(stdout);
  expect(raw?.duration).toBeUndefined();
  expect(raw?.elapsed).toBeUndefined();
});

test("parses base64 artwork with its MIME type", () => {
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const art = parseArtwork([bytes.toString("base64"), "image/png"].join("\n"));
  expect(art?.contentType).toBe("image/png");
  expect(Buffer.from(art?.data ?? []).equals(bytes)).toBe(true);
});

test("artwork defaults the MIME type when absent", () => {
  const art = parseArtwork(Buffer.from([1, 2, 3]).toString("base64"));
  expect(art?.contentType).toBe("image/jpeg");
});

test("no artwork: null/empty output is null", () => {
  expect(parseArtwork("null")).toBeNull();
  expect(parseArtwork("")).toBeNull();
});

test("parses realistic nowplaying-cli formatting (float seconds, CRLF, padding)", () => {
  // `nowplaying-cli` prints zero-padded floats and may emit CRLF line endings.
  const stdout = "Clair de Lune\r\nDebussy\r\nnull\r\n300.000000\r\n42.500000\r\n1.000000\r\n";
  expect(parseNowPlaying(stdout)).toEqual({
    title: "Clair de Lune",
    artist: "Debussy",
    duration: 300,
    elapsed: 42.5,
    playing: true,
  });
});

test("the control allowlist rejects an unknown verb before spawning anything", () => {
  // Defence in depth alongside the route validation — never shell out a stray verb.
  expect(defaultProbes.control("rm -rf" as never)).rejects.toBeInstanceOf(NowPlayingError);
});
