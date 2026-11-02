import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import type { NowPlayingTrack } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { NowPlayingTile } from "@web/components/tiles/now-playing-tile";

const realSetInterval = globalThis.setInterval;
const realClearInterval = globalThis.clearInterval;
const ticks: Array<() => void> = [];
let now = 1_000_000;
let nowSpy: ReturnType<typeof spyOn>;

beforeEach(() => {
  ticks.length = 0;
  now = 1_000_000;
  nowSpy = spyOn(Date, "now").mockImplementation(() => now);
  globalThis.setInterval = ((fn: () => void) => {
    ticks.push(fn);
    return ticks.length;
  }) as unknown as typeof setInterval;
  globalThis.clearInterval = (() => {}) as typeof clearInterval;
});
afterEach(() => {
  cleanup();
  nowSpy.mockRestore();
  globalThis.setInterval = realSetInterval;
  globalThis.clearInterval = realClearInterval;
});

test("the 1 Hz tick re-renders only the progress, not the whole tile", () => {
  // `artworkUrl` is read only by <Artwork>, a child of the tile's Track: its reads count Track renders.
  let artworkReads = 0;
  const track = {
    title: "Song",
    artist: "Band",
    playing: true,
    duration: 200,
    elapsed: 10,
    elapsedAt: now,
    get artworkUrl() {
      artworkReads++;
      return "http://x.test/a.png";
    },
  } as unknown as NowPlayingTrack;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY, retry: false } },
  });
  queryClient.setQueryData(["nowplaying"], { track });
  render(
    <QueryClientProvider client={queryClient}>
      <NowPlayingTile />
    </QueryClientProvider>,
  );
  expect(screen.getByText("0:10")).toBeTruthy();
  const reads = artworkReads;
  expect(ticks.length).toBe(1);

  for (let i = 0; i < 3; i++) {
    now += 1000;
    act(() => ticks[0]?.());
  }
  expect(screen.getByText("0:13")).toBeTruthy();
  expect(artworkReads).toBe(reads);
});
