import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Dashboard } from "@web/components/dashboard";
import { whenFirstPainted } from "@web/widgets/after-first-paint";

afterEach(cleanup);

// A stand-in for the browser's paint timing: the test decides when the first paint happens.
let observers: ((entries: { name: string }[]) => void)[] = [];
const OrigObserver = globalThis.PerformanceObserver;

class FakeObserver {
  static supportedEntryTypes = ["paint"];
  constructor(private cb: (list: { getEntries: () => { name: string }[] }) => void) {}
  observe() {
    observers.push((entries) => this.cb({ getEntries: () => entries }));
  }
  disconnect() {}
}

function firstContentfulPaint() {
  for (const notify of observers) notify([{ name: "first-contentful-paint" }]);
}

const origFetch = globalThis.fetch;
let urls: string[] = [];

beforeEach(() => {
  observers = [];
  urls = [];
  globalThis.PerformanceObserver = FakeObserver as unknown as typeof PerformanceObserver;
  globalThis.fetch = ((url: string) => {
    urls.push(String(url));
    return Promise.resolve(
      new Response(String(url).endsWith("/api/widgets") ? '{"dir":"","widgets":[]}' : "{}"),
    );
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.PerformanceObserver = OrigObserver;
  globalThis.fetch = origFetch;
});

const tick = () => new Promise((r) => setTimeout(r, 20));

test("whenFirstPainted waits for the first contentful paint, then runs once in a later task", async () => {
  let calls = 0;
  whenFirstPainted(() => calls++);
  await tick();
  expect(calls).toBe(0);
  firstContentfulPaint();
  expect(calls).toBe(0); // a task later, not inside the paint callback
  await tick();
  expect(calls).toBe(1);
  firstContentfulPaint();
  await tick();
  expect(calls).toBe(1);
});

test("whenFirstPainted can be cancelled before the paint", async () => {
  let calls = 0;
  const cancel = whenFirstPainted(() => calls++);
  cancel();
  firstContentfulPaint();
  await tick();
  expect(calls).toBe(0);
});

test("without paint timing it waits for the first animation frame", async () => {
  globalThis.PerformanceObserver = undefined as unknown as typeof PerformanceObserver;
  let calls = 0;
  whenFirstPainted(() => calls++);
  expect(calls).toBe(0);
  await waitFor(() => expect(calls).toBe(1));
});

test("the dashboard does not ask for the widget list until the first paint", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  // The built-in tiles are seeded (no request, no noise); only the widget list is not.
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
  render(
    <QueryClientProvider client={client}>
      <Dashboard onSettingsOpen={() => {}} />
    </QueryClientProvider>,
  );
  await tick();
  expect(urls.filter((u) => u.endsWith("/api/widgets"))).toHaveLength(0);
  firstContentfulPaint();
  await waitFor(() => expect(urls.filter((u) => u.endsWith("/api/widgets"))).toHaveLength(1));
});

test("the dashboard page never imports the widget runtime, the kit or preact: frames load them", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  // The runtime (preact, the kit, the bootstrap) is its own build, loaded by the frames. A static or
  // dynamic import of it from the page would pull a second UI library into the dashboard bundle.
  const runtimeImport =
    /from "(?:@web\/widgets\/(?:kit|runtime|frame-bridge)|\.\/(?:kit|runtime|frame-bridge)|preact[^"]*)"|import\("(?:@web\/widgets\/(?:kit|runtime)|preact[^"]*)"\)/;
  for (const file of [
    "../main.tsx",
    "../components/dashboard.tsx",
    "./placement.ts",
    "./widget-tile.tsx",
    "./widget-frame.tsx",
    "./host-bridge.ts",
  ]) {
    expect(read(file), file).not.toMatch(runtimeImport);
  }
});

test("the frames start after the first paint: the iframe is only rendered from the widget list, which loads after it", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  // The widget list request waits for the first paint (WidgetsLoader), and a frame exists only for a
  // widget in that list.
  expect(read("./placement.ts")).toMatch(/useAfterFirstPaint\(\)/);
  expect(read("./widget-tile.tsx")).toMatch(/<WidgetFrame/);
});
