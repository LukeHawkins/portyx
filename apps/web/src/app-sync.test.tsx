import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import type { PortyxConfig } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { App } from "@web/App";
import * as dashboard from "@web/components/dashboard";
import * as restoreNotice from "@web/components/restore-notice";
import * as wallpaper from "@web/components/wallpaper";
import { setAiAvailableOverride } from "@web/lib/use-ai-available";
import { useUiStore } from "@web/store/ui";

const origFetch = globalThis.fetch;
const origEventSource = (globalThis as { EventSource?: unknown }).EventSource;

beforeEach(() => {
  // Nothing answers: the queries stay pending and the test drives the cache by hand.
  globalThis.fetch = (() => new Promise(() => {})) as unknown as typeof fetch;
  (globalThis as { EventSource?: unknown }).EventSource = undefined;
  setAiAvailableOverride(false);
  localStorage.setItem("portyx.prefsMigrated", "1");
});

afterEach(() => {
  cleanup();
  globalThis.fetch = origFetch;
  (globalThis as { EventSource?: unknown }).EventSource = origEventSource;
  setAiAvailableOverride(null);
  useUiStore.setState({ theme: "dark", accentColor: null });
});

function config(over: Partial<PortyxConfig["settings"]>): PortyxConfig {
  return {
    services: [],
    shortcuts: [],
    settings: { theme: "dark", displayName: "a", ...over } as PortyxConfig["settings"],
  };
}

test("a config change does not re-render the page tree under App", () => {
  // The three direct children of App (all non-memo) count one render per App render.
  const counts = { dashboard: 0, wallpaper: 0, restore: 0 };
  const spies = [
    spyOn(dashboard, "Dashboard").mockImplementation(() => {
      counts.dashboard++;
      return <></>;
    }),
    spyOn(wallpaper, "Wallpaper").mockImplementation(() => {
      counts.wallpaper++;
      return <></>;
    }),
    spyOn(restoreNotice, "RestoreNotice").mockImplementation(() => {
      counts.restore++;
      return <></>;
    }),
  ];
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
  );
  const before = { ...counts };
  expect(before.dashboard).toBeGreaterThan(0);

  act(() => {
    queryClient.setQueryData(["config"], config({ displayName: "b" }));
  });
  act(() => {
    queryClient.setQueryData(["config"], config({ displayName: "c", theme: "light" }));
  });
  act(() => {
    useUiStore.setState({ theme: "light" });
  });

  expect(counts).toEqual(before);
  for (const spy of spies) spy.mockRestore();
});
