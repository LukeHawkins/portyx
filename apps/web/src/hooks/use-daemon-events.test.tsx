import { afterEach, beforeEach, expect, test } from "bun:test";
import type { PortyxConfig, ServicesResponse, WidgetsResponse } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { useUiStore } from "@web/store/ui";
import type { ReactNode } from "react";
import { useDaemonEvents } from "./use-daemon-events";

/** A controllable EventSource stand-in: capture listeners, emit frames by hand. */
class FakeEventSource {
  static last: FakeEventSource | null = null;
  url: string;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private readonly listeners = new Map<string, (event: { data: string }) => void>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.last = this;
  }

  addEventListener(type: string, cb: (event: { data: string }) => void) {
    this.listeners.set(type, cb);
  }

  close() {
    this.closed = true;
  }

  /** Test helper: deliver a named event with a raw `data` payload. */
  emit(type: string, data: string) {
    this.listeners.get(type)?.({ data });
  }
}

const sampleConfig: PortyxConfig = {
  services: [],
  shortcuts: [],
  settings: {
    theme: "light",
    showShortcutLabels: true,
    showClockSweep: true,
    accentColor: null,
    backupDir: null,
    displayName: "testuser",
    wallpaper: null,
    wallpapersDir: null,
    background: { mode: "gradient", gradient: "midnight", color: "#0b0d12" },
    location: { lat: 0, lon: 0, label: "Nowhere" },
    intervals: { services: 5000, nowPlaying: 2000, weather: 900000 },
    gateway: { baseUrl: "http://localhost:8787" },
    overlayOpacity: 1,
    searchHistory: true,
    tabPriority: ["search", "quick-launch", "shortcuts"],
  },
};

let originalEventSource: unknown;
let queryClient: QueryClient;

/** Drive `document.hidden` and fire the visibilitychange the hook listens for. */
function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  originalEventSource = (globalThis as { EventSource?: unknown }).EventSource;
  (globalThis as { EventSource?: unknown }).EventSource = FakeEventSource;
  FakeEventSource.last = null;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  queryClient = new QueryClient();
  localStorage.clear();
  localStorage.setItem("portyx.prefsMigrated", "1");
  useUiStore.setState({
    theme: "dark",
    connected: true,
    showShortcutLabels: true,
    showClockSweep: true,
    accentColor: null,
  });
});

afterEach(() => {
  (globalThis as { EventSource?: unknown }).EventSource = originalEventSource;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
});

function mountHook() {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => useDaemonEvents(), { wrapper });
}

test("folds a config frame into the cache and syncs the theme", () => {
  mountHook();
  FakeEventSource.last?.emit("config", JSON.stringify(sampleConfig));

  expect(queryClient.getQueryData<PortyxConfig>(["config"])).toEqual(sampleConfig);
  expect(useUiStore.getState().theme).toBe("light");
});

test("applies a services frame", () => {
  mountHook();
  const payload: ServicesResponse = {
    services: [{ port: 3000, name: "Dev", online: true, pinned: true, autoDiscovered: true }],
  };
  FakeEventSource.last?.emit("services", JSON.stringify(payload));
  expect(queryClient.getQueryData<ServicesResponse>(["services"])).toEqual(payload);
});

test("applies a widgets frame", () => {
  mountHook();
  const payload: WidgetsResponse = {
    dir: "/rice/widgets",
    widgets: [
      {
        id: "btc",
        manifest: { title: "Bitcoin" },
        enabled: true,
        frameUrl: "/widgets/btc/frame?v=abc",
        error: null,
      },
    ],
  };
  FakeEventSource.last?.emit("widgets", JSON.stringify(payload));
  expect(queryClient.getQueryData<WidgetsResponse>(["widgets"])).toEqual(payload);
});

test("swallows a malformed frame without applying or throwing", () => {
  mountHook();
  // A good frame lands…
  FakeEventSource.last?.emit("services", JSON.stringify({ services: [] }));
  // …a malformed one is ignored (no throw, prior data preserved).
  expect(() => FakeEventSource.last?.emit("services", "{not json")).not.toThrow();
  expect(queryClient.getQueryData<ServicesResponse>(["services"])).toEqual({ services: [] });
});

test("a malformed config frame doesn't clobber the theme", () => {
  mountHook();
  FakeEventSource.last?.emit("config", JSON.stringify(sampleConfig));
  expect(useUiStore.getState().theme).toBe("light");
  FakeEventSource.last?.emit("config", "garbage");
  // Still the last good theme; the bad frame was dropped.
  expect(useUiStore.getState().theme).toBe("light");
});

test("tracks connection state via onopen / onerror", () => {
  mountHook();
  const source = FakeEventSource.last;
  expect(source).not.toBeNull();

  source?.onerror?.();
  expect(useUiStore.getState().connected).toBe(false);

  source?.onopen?.();
  expect(useUiStore.getState().connected).toBe(true);
});

test("closes the EventSource on unmount", () => {
  const { unmount } = mountHook();
  const source = FakeEventSource.last;
  unmount();
  expect(source?.closed).toBe(true);
});

test("does not open a connection while the tab starts hidden", () => {
  setHidden(true);
  mountHook();
  // Nothing connected: the daemon's monitors stay idle for a backgrounded tab.
  expect(FakeEventSource.last).toBeNull();
});

test("closes on hide and reconnects on show", () => {
  mountHook();
  const opened = FakeEventSource.last;
  expect(opened).not.toBeNull();

  // Backgrounding the tab drops the stream so the daemon can go idle.
  setHidden(true);
  expect(opened?.closed).toBe(true);
  expect("tabHidden" in document.documentElement.dataset).toBe(true);

  // Re-showing reconnects with a fresh EventSource and clears the motion gate.
  setHidden(false);
  expect(FakeEventSource.last).not.toBe(opened);
  expect(FakeEventSource.last?.closed).toBe(false);
  expect("tabHidden" in document.documentElement.dataset).toBe(false);
});

test("a config frame syncs labels, clock sweep and accent into the store", () => {
  mountHook();
  const accent = { accent: "oklch(0.72 0.18 155)", fg: "oklch(0.18 0.03 210)" };
  FakeEventSource.last?.emit(
    "config",
    JSON.stringify({
      ...sampleConfig,
      settings: {
        ...sampleConfig.settings,
        showShortcutLabels: false,
        showClockSweep: false,
        accentColor: accent,
      },
    }),
  );
  const s = useUiStore.getState();
  expect(s.showShortcutLabels).toBe(false);
  expect(s.showClockSweep).toBe(false);
  expect(s.accentColor).toEqual(accent);
});

test("a config frame with a new wallpapers folder refreshes the wallpaper list", () => {
  mountHook();
  queryClient.setQueryData(["wallpapers"], { dir: "/a", wallpapers: ["x.jpg"], error: null });
  queryClient.setQueryData<PortyxConfig>(["config"], {
    ...sampleConfig,
    settings: { ...sampleConfig.settings, wallpapersDir: "/a" },
  });
  FakeEventSource.last?.emit(
    "config",
    JSON.stringify({
      ...sampleConfig,
      settings: { ...sampleConfig.settings, wallpapersDir: "/b" },
    }),
  );
  expect(queryClient.getQueryState(["wallpapers"])?.isInvalidated).toBe(true);
});

test("a config frame with the same wallpapers folder leaves the wallpaper list alone", () => {
  mountHook();
  queryClient.setQueryData(["wallpapers"], { dir: "/a", wallpapers: ["x.jpg"], error: null });
  queryClient.setQueryData<PortyxConfig>(["config"], {
    ...sampleConfig,
    settings: { ...sampleConfig.settings, wallpapersDir: "/a" },
  });
  FakeEventSource.last?.emit(
    "config",
    JSON.stringify({
      ...sampleConfig,
      settings: { ...sampleConfig.settings, wallpapersDir: "/a" },
    }),
  );
  expect(queryClient.getQueryState(["wallpapers"])?.isInvalidated).toBe(false);
});

test("a theme frame sets the link version, then removes it when the file is gone", () => {
  document.getElementById("portyx-user-theme")?.remove();
  mountHook();
  const base = { path: "/p/theme.css", error: null };
  FakeEventSource.last?.emit("theme", JSON.stringify({ ...base, exists: true, version: "v7" }));
  expect(document.getElementById("portyx-user-theme")?.getAttribute("href")).toBe(
    "/api/theme.css?v=v7",
  );
  FakeEventSource.last?.emit("theme", JSON.stringify({ ...base, exists: true, version: "v8" }));
  expect(document.getElementById("portyx-user-theme")?.getAttribute("href")).toBe(
    "/api/theme.css?v=v8",
  );
  FakeEventSource.last?.emit("theme", JSON.stringify({ ...base, exists: false, version: null }));
  expect(document.getElementById("portyx-user-theme")).toBeNull();
});

test("each stream open refreshes ai-status and health, so AI tools return after a daemon restart", () => {
  mountHook();
  queryClient.setQueryData(["ai-status"], { available: false });
  queryClient.setQueryData(["health"], { warnings: [] });
  FakeEventSource.last?.onerror?.();
  expect(queryClient.getQueryState(["ai-status"])?.isInvalidated).toBe(false);
  FakeEventSource.last?.onopen?.();
  expect(queryClient.getQueryState(["ai-status"])?.isInvalidated).toBe(true);
  expect(queryClient.getQueryState(["health"])?.isInvalidated).toBe(true);
});
