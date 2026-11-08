import { afterEach, expect, mock, test } from "bun:test";
import type { WidgetInfo, WidgetsResponse } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";

// Count the renders of the search bar. It sits inside the clock card and is not memoised, so it
// renders each time the clock card renders. The wrapper calls the real component.
const realSearch = await import("@web/components/search-bar");
const SearchBar = realSearch.SearchBar;
let searchRenders = 0;
mock.module("@web/components/search-bar", () => ({
  ...realSearch,
  SearchBar: () => {
    searchRenders++;
    return SearchBar();
  },
}));
const { Dashboard } = await import("@web/components/dashboard");

afterEach(cleanup);

const widget = (id: string, rest: Partial<WidgetInfo> = {}): WidgetInfo => ({
  id,
  manifest: { title: id },
  enabled: true,
  frameUrl: null,
  error: "not loaded in this test",
  ...rest,
});

test("a change to the other widgets does not render the clock card again", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  client.setQueryData(["config"], {
    shortcuts: [],
    services: [],
    settings: {
      theme: "dark",
      searchHistory: true,
      displayName: "Luke",
      location: { label: "Prague", latitude: 50.08, longitude: 14.43, timezone: "Europe/Prague" },
      intervals: {},
      tabPriority: ["search", "shortcuts"],
      showShortcutLabels: true,
      showClockSweep: false,
      disabledWidgets: [],
    },
  });
  client.setQueryData(["shortcuts"], { shortcuts: [] });
  client.setQueryData(["todos"], { todos: [] });
  client.setQueryData(["services"], { services: [] });
  client.setQueryData(["weather"], { weather: null });
  client.setQueryData(["nowplaying"], { track: null });
  const clock = widget("face", { manifest: { title: "Face", replaces: "clock" } });
  const first: WidgetsResponse = { dir: "/w", widgets: [clock, widget("a")] };
  client.setQueryData(["widgets"], first);
  render(
    <QueryClientProvider client={client}>
      <Dashboard onSettingsOpen={() => {}} />
    </QueryClientProvider>,
  );
  await act(async () => {});
  expect(searchRenders).toBeGreaterThan(0);

  searchRenders = 0;
  // A widget joins: the placement changes (a new right-column list), the clock widget does not.
  await act(async () => {
    client.setQueryData(["widgets"], {
      dir: "/w",
      widgets: [{ ...clock }, widget("a"), widget("b")],
    });
    await new Promise((r) => setTimeout(r, 30));
  });
  expect(searchRenders).toBe(0);

  // The clock widget itself changes: the card renders.
  await act(async () => {
    client.setQueryData(["widgets"], {
      dir: "/w",
      widgets: [{ ...clock, frameUrl: "/widgets/face/frame?v=2" }, widget("a"), widget("b")],
    });
    await new Promise((r) => setTimeout(r, 30));
  });
  expect(searchRenders).toBeGreaterThan(0);
});
