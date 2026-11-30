import { afterEach, beforeEach, expect, test } from "bun:test";
import type { PortyxConfig } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SettingsDialog } from "@web/components/settings-dialog";

const origFetch = globalThis.fetch;
let patches: unknown[];

const config: PortyxConfig = {
  services: [],
  shortcuts: [],
  settings: {
    theme: "dark",
    showShortcutLabels: true,
    showClockSweep: true,
    accentColor: null,
    backupDir: null,
    displayName: "Alex",
    wallpaper: null,
    wallpapersDir: null,
    background: { mode: "gradient", gradient: "midnight", color: "#0b0d12" },
    location: { lat: 51.5, lon: -0.12, label: "London" },
    intervals: { services: 5000, nowPlaying: 2000, weather: 900000 },
    gateway: { baseUrl: "http://localhost:8787" },
    overlayOpacity: 1,
    searchHistory: true,
    tabPriority: ["search", "quick-launch", "shortcuts"],
  },
};

beforeEach(() => {
  patches = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      const body = JSON.parse(String(init.body));
      patches.push(body);
      return new Response(JSON.stringify({ ...config, settings: { ...config.settings, ...body } }));
    }
    if (String(url).endsWith("/api/wallpapers")) {
      return new Response(JSON.stringify({ dir: null, wallpapers: [], error: null }));
    }
    return new Response(JSON.stringify(config));
  }) as unknown as typeof fetch;
});
afterEach(() => {
  cleanup();
  globalThis.fetch = origFetch;
});

test("the Check for updates switch is on by default and PATCHes updateCheck", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  client.setQueryData<PortyxConfig>(["config"], config);
  render(
    <QueryClientProvider client={client}>
      <SettingsDialog onClose={() => {}} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText(/Advanced/i));
  expect(screen.getByText("Once a day, portyx asks GitHub if a new version is out.")).toBeTruthy();
  const row = screen.getByRole("button", { name: "Check for updates" });
  expect(row.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(row);
  await waitFor(() => expect(patches).toEqual([{ updateCheck: false }]));
});
