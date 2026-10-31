import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";
import type { PortyxConfig } from "@shared";
import { PREFS_MIGRATED_KEY, resetMigrationState, syncConfigToStore } from "@web/lib/config-sync";
import { useUiStore } from "@web/store/ui";

function configWith(settings: Partial<PortyxConfig["settings"]> = {}): PortyxConfig {
  return {
    services: [],
    shortcuts: [],
    settings: {
      theme: "dark",
      showShortcutLabels: true,
      showClockSweep: true,
      accentColor: null,
      backupDir: null,
      displayName: "testuser",
      background: { mode: "gradient", gradient: "midnight", color: "#0b0d12" },
      wallpapersDir: null,
      wallpaper: null,
      location: { lat: 0, lon: 0, label: "Nowhere" },
      intervals: { services: 5000, nowPlaying: 2000, weather: 900000 },
      gateway: { baseUrl: "http://localhost:8787" },
      overlayOpacity: 1,
      searchHistory: true,
      tabPriority: ["search", "quick-launch", "shortcuts"],
      ...settings,
    },
  };
}

const origFetch = globalThis.fetch;
let patches: unknown[];

/** Stub fetch: PATCH /api/config echoes the saved config (defaults + the patch). */
function stubFetch(fail: false | "http" | "network" = false) {
  patches = [];
  globalThis.fetch = mock(async (_url: string, init?: RequestInit) => {
    if (fail === "network") throw new TypeError("Failed to fetch");
    if (fail === "http") return new Response(JSON.stringify({ error: "bad" }), { status: 400 });
    const patch = JSON.parse(String(init?.body));
    patches.push(patch);
    return new Response(JSON.stringify(configWith(patch)), { status: 200 });
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  resetMigrationState();
  localStorage.clear();
  useUiStore.setState({
    theme: "dark",
    showShortcutLabels: true,
    showClockSweep: true,
    accentColor: null,
  });
  stubFetch();
});

afterEach(() => {
  localStorage.clear();
});

afterAll(() => {
  globalThis.fetch = origFetch;
});

test("migration PATCHes only the local prefs that exist, then sets the marker", async () => {
  localStorage.setItem("portyx.showClockSweep", "false");
  await syncConfigToStore(configWith());

  expect(patches).toEqual([{ showClockSweep: false }]);
  expect(localStorage.getItem(PREFS_MIGRATED_KEY)).toBe("1");
  // The saved config (with the migrated value) is applied to the store.
  expect(useUiStore.getState().showClockSweep).toBe(false);
});

test("migration sends the accent object and a labels value together", async () => {
  const accent = { accent: "oklch(0.8 0.12 192)", fg: "oklch(0.18 0.03 210)" };
  localStorage.setItem("portyx.accentColor", JSON.stringify(accent));
  localStorage.setItem("portyx.showShortcutLabels", "false");
  await syncConfigToStore(configWith());

  expect(patches).toEqual([{ showShortcutLabels: false, accentColor: accent }]);
  expect(useUiStore.getState().accentColor).toEqual(accent);
});

test("migration runs once: with the marker, config wins and no PATCH is sent", async () => {
  localStorage.setItem(PREFS_MIGRATED_KEY, "1");
  localStorage.setItem("portyx.showClockSweep", "false");
  await syncConfigToStore(configWith({ showClockSweep: true }));

  expect(patches).toEqual([]);
  expect(useUiStore.getState().showClockSweep).toBe(true);
  // The cache is refreshed from config.
  expect(localStorage.getItem("portyx.showClockSweep")).toBe("true");
});

test("a browser with no local prefs sets the marker without a PATCH and adopts config", async () => {
  await syncConfigToStore(configWith({ showShortcutLabels: false }));

  expect(patches).toEqual([]);
  expect(localStorage.getItem(PREFS_MIGRATED_KEY)).toBe("1");
  expect(useUiStore.getState().showShortcutLabels).toBe(false);
});

test("a daemon error sets the marker and still applies the config", async () => {
  stubFetch("http");
  localStorage.setItem("portyx.showClockSweep", "false");
  useUiStore.setState({ showClockSweep: false });
  await syncConfigToStore(configWith({ showClockSweep: true }));

  expect(localStorage.getItem(PREFS_MIGRATED_KEY)).toBe("1");
  expect(useUiStore.getState().showClockSweep).toBe(true);
});

test("a network error keeps local values, leaves the marker unset and sends one PATCH only", async () => {
  stubFetch("network");
  const calls = globalThis.fetch as unknown as ReturnType<typeof mock>;
  localStorage.setItem("portyx.showClockSweep", "false");
  useUiStore.setState({ showClockSweep: false });
  const cfg = configWith({ showClockSweep: true });
  await syncConfigToStore(cfg);
  await syncConfigToStore(cfg); // a second SSE frame must not PATCH again
  await syncConfigToStore(cfg);

  expect(calls).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem(PREFS_MIGRATED_KEY)).toBeNull();
  expect(localStorage.getItem("portyx.showClockSweep")).toBe("false");
  expect(useUiStore.getState().showClockSweep).toBe(false);
});
