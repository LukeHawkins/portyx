import { afterEach, expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";

// Render counters. Each wrapper calls the real module, so behaviour is unchanged.
// - reveal: useReveal runs once per Dashboard render.
// - tabIndex / historyEnabled: each call is one render of a component that reads the config.
const realReveal = await import("@web/hooks/use-reveal");
const realTab = await import("@web/lib/use-tab-index");
const realHistory = await import("@web/lib/use-history-enabled");
// Bind the real functions first: mock.module patches the live module in place.
const reveal = realReveal.useReveal;
const tabIndex = realTab.useTabIndex;
const historyEnabled = realHistory.useHistoryEnabled;
const counts = { dashboard: 0, tabIndex: 0, historyEnabled: 0 };
mock.module("@web/hooks/use-reveal", () => ({
  ...realReveal,
  useReveal: (ready: boolean[]) => {
    counts.dashboard++;
    return reveal(ready);
  },
}));
mock.module("@web/lib/use-tab-index", () => ({
  ...realTab,
  useTabIndex: (target: Parameters<typeof tabIndex>[0]) => {
    counts.tabIndex++;
    return tabIndex(target);
  },
}));
mock.module("@web/lib/use-history-enabled", () => ({
  ...realHistory,
  useHistoryEnabled: () => {
    counts.historyEnabled++;
    return historyEnabled();
  },
}));
const { Dashboard } = await import("@web/components/dashboard");

afterEach(cleanup);

test("a config change re-renders neither Dashboard nor the tiles that do not use the changed field", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  const config = {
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
    },
  };
  client.setQueryData(["config"], config);
  client.setQueryData(["shortcuts"], { shortcuts: [] });
  client.setQueryData(["todos"], { todos: [] });
  client.setQueryData(["services"], { services: [] });
  client.setQueryData(["weather"], { weather: null });
  client.setQueryData(["nowplaying"], { track: null });
  render(
    <QueryClientProvider client={client}>
      <Dashboard onSettingsOpen={() => {}} />
    </QueryClientProvider>,
  );
  await act(async () => {});

  counts.dashboard = 0;
  counts.tabIndex = 0;
  counts.historyEnabled = 0;
  // A config PATCH answer: a new object with one unrelated setting changed.
  await act(async () => {
    client.setQueryData(["config"], {
      ...config,
      settings: { ...config.settings, theme: "light" },
    });
    // TanStack batches observer notifications on a timer: let them flush.
    await new Promise((r) => setTimeout(r, 30));
  });
  console.log("RENDERS after config PATCH", JSON.stringify(counts));
  expect(counts.dashboard).toBe(0);
  expect(counts.tabIndex).toBe(0);
  expect(counts.historyEnabled).toBe(0);
});
