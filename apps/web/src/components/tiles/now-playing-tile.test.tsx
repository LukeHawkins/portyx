import { afterEach, expect, test } from "bun:test";
import type { NowPlayingState } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { NowPlayingTile } from "@web/components/tiles/now-playing-tile";

// RTL's auto-cleanup doesn't fire under bun:test (see services-tile.test.tsx).
afterEach(cleanup);

function renderWith(state: NowPlayingState) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData<NowPlayingState>(["nowplaying"], state);
  render(
    <QueryClientProvider client={queryClient}>
      <NowPlayingTile />
    </QueryClientProvider>,
  );
}

test("shows the empty state when nothing is playing", () => {
  renderWith({ track: null });
  expect(screen.getByText("Nothing Playing")).toBeTruthy();
});

test("renders track metadata, timestamps, and transport controls", () => {
  renderWith({
    track: {
      title: "Mr. Brightside",
      artist: "The Killers",
      album: "Hot Fuss",
      duration: 222,
      elapsed: 63,
      playing: true,
    },
  });

  expect(screen.getByText("Mr. Brightside")).toBeTruthy();
  expect(screen.getByText("The Killers")).toBeTruthy();
  // Elapsed + total formatted as m:ss.
  expect(screen.getByText("1:03")).toBeTruthy();
  expect(screen.getByText("3:42")).toBeTruthy();

  expect(screen.getByLabelText("Previous")).toBeTruthy();
  expect(screen.getByLabelText("Next")).toBeTruthy();
  // Playing → the control offers Pause.
  expect(screen.getByLabelText("Pause")).toBeTruthy();
});

test("a paused track offers Play", () => {
  renderWith({ track: { title: "Track", playing: false } });
  expect(screen.getByLabelText("Play")).toBeTruthy();
});

test("a playing position is interpolated forward from its measurement time", () => {
  // elapsed was sampled 5s ago → the live position the bar shows is 60 + 5 = 65s
  // ("1:05"), not the stale 60 ("1:00"). This is the timeline-accuracy fix.
  renderWith({
    track: {
      title: "Track",
      playing: true,
      duration: 222,
      elapsed: 60,
      elapsedAt: Date.now() - 5_000,
    },
  });
  expect(screen.getByText("1:05")).toBeTruthy();
});

test("a paused position is shown as-is (no forward interpolation)", () => {
  renderWith({
    track: {
      title: "Track",
      playing: false,
      duration: 222,
      elapsed: 60,
      elapsedAt: Date.now() - 5_000,
    },
  });
  expect(screen.getByText("1:00")).toBeTruthy();
});
