import { afterEach, expect, test } from "bun:test";
import type { NowPlayingState } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { NowPlayingTile } from "@web/components/tiles/now-playing-tile";

// RTL's auto-cleanup doesn't fire under bun:test (see services-tile.test.tsx).
afterEach(cleanup);

function renderWith(state: NowPlayingState, extraSettings: Record<string, unknown> = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData<NowPlayingState>(["nowplaying"], state);
  queryClient.setQueryData(["config"], { settings: extraSettings });
  render(
    <QueryClientProvider client={queryClient}>
      <NowPlayingTile />
    </QueryClientProvider>,
  );
  return queryClient;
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

const playing: NowPlayingState = {
  track: { title: "Song", artist: "Band", duration: 100, elapsed: 5, playing: true },
};

test("transport controls take their Tab slot from settings.tabPriority, or 0 when not listed", () => {
  renderWith(playing, { tabPriority: ["search", "now-playing"] });
  for (const label of ["Previous", "Pause", "Next"]) {
    expect(screen.getByLabelText(label).tabIndex).toBe(2);
  }
  cleanup();
  renderWith(playing, { tabPriority: [] });
  for (const label of ["Previous", "Pause", "Next"]) {
    expect(screen.getByLabelText(label).tabIndex).toBe(0);
  }
});

test("the empty state text is not dimmed by a card-wide opacity", () => {
  renderWith({ track: null });
  const text = screen.getByText("Nothing Playing");
  for (let el: HTMLElement | null = text; el; el = el.parentElement) {
    expect(el.className).not.toMatch(/(^|\s)opacity-/);
  }
});

test("focus stays on Next when the track changes", async () => {
  const client = renderWith(playing);
  const next = screen.getByLabelText("Next");
  next.focus();
  expect(document.activeElement).toBe(next);
  client.setQueryData<NowPlayingState>(["nowplaying"], {
    track: { title: "Other", artist: "Band", duration: 90, elapsed: 0, playing: true },
  });
  await waitFor(() => expect(screen.getByText("Other")).toBeTruthy());
  expect(screen.getByLabelText("Next")).toBe(next);
  expect(document.activeElement).toBe(next);
});

test("the progress bar animates transform scaleX from the left, not width", () => {
  renderWith({ track: { title: "Track", playing: false, duration: 200, elapsed: 50 } });
  const bar = screen.getByTestId("np-progress-bar");
  expect(bar.style.transform).toBe("scaleX(0.25)");
  expect(bar.style.width).toBe("");
  expect(bar.className).toContain("origin-left");
  expect(bar.className).not.toContain("transition-[width]");
});

test("when media-control is missing, the tile says how to install it instead of Nothing playing", () => {
  renderWith({ track: null, available: false });
  expect(screen.getByText("Install media-control to see what is playing")).toBeTruthy();
  expect(screen.getByText("brew install media-control")).toBeTruthy();
  expect(screen.queryByText(/Nothing playing/i)).toBeNull();
});
