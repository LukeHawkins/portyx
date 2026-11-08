import { afterEach, beforeEach, expect, test } from "bun:test";
import { WIDGET_KIT_DTS, WIDGET_KIT_GLOBAL } from "@shared";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  Button,
  installWidgetKit,
  List,
  Muted,
  Stat,
  useFetchJson,
  useInterval,
  useNow,
  WidgetIdContext,
  widgetKit,
} from "@web/widgets/kit";
import type { ReactNode } from "react";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";

afterEach(cleanup);

// --- the kit components -----------------------------------------------------

test("Stat shows the label, the value and the optional sub line", () => {
  render(<Stat label="BTC" value="64,210" sub="up 2%" />);
  expect(screen.getByText("BTC")).toBeTruthy();
  expect(screen.getByText("64,210").className).toContain("font-display");
  expect(screen.getByText("up 2%")).toBeTruthy();
});

test("Stat without sub renders no sub line", () => {
  const { container } = render(<Stat label="Users" value={42} />);
  expect(container.querySelectorAll("span")).toHaveLength(2);
});

test("List renders a row per item with its value", () => {
  render(<List items={[{ label: "One", value: "1" }, { label: "Two" }]} />);
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByText("One")).toBeTruthy();
  expect(screen.getByText("1")).toBeTruthy();
});

test("List opens an https href in a new tab with rel noopener noreferrer", () => {
  render(<List items={[{ label: "Docs", href: "https://example.com/a" }]} />);
  const link = screen.getByRole("link", { name: /Docs/ });
  expect(link.getAttribute("href")).toBe("https://example.com/a");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
});

test("List makes no link of a javascript:, data: or relative href", () => {
  render(
    <List
      items={[
        { label: "Bad", href: "javascript:alert(1)" },
        { label: "Data", href: "data:text/html,x" },
        { label: "Rel", href: "/api/config" },
      ]}
    />,
  );
  expect(screen.queryAllByRole("link")).toHaveLength(0);
  expect(screen.getByText("Bad")).toBeTruthy();
});

test("Button calls onClick, has a pointer cursor and a focus ring", () => {
  let clicks = 0;
  render(<Button onClick={() => clicks++}>Refresh</Button>);
  const button = screen.getByRole("button", { name: "Refresh" });
  fireEvent.click(button);
  expect(clicks).toBe(1);
  expect(button.className).toContain("cursor-pointer");
  expect(button.className).toContain("focus-visible:ring-2");
});

test("Muted renders small muted text", () => {
  render(<Muted>Nothing yet</Muted>);
  expect(screen.getByText("Nothing yet").className).toContain("text-muted-foreground");
});

// --- the kit on the window --------------------------------------------------

test("installWidgetKit sets React, the jsx runtime and the kit on window.__portyxKit", () => {
  delete (window as unknown as Record<string, unknown>)[WIDGET_KIT_GLOBAL];
  installWidgetKit();
  const kit = (window as unknown as Record<string, typeof widgetKit>)[WIDGET_KIT_GLOBAL];
  expect(kit).toBe(widgetKit);
  expect(kit.jsx).toBe(jsxRuntime.jsx);
  expect(kit.jsxs).toBe(jsxRuntime.jsxs);
  expect(kit.Fragment).toBe(React.Fragment);
  expect(kit.React.useState).toBe(React.useState);
  expect(kit.React.default).toBe(React);
  for (const name of ["Stat", "List", "Button", "Muted", "useFetchJson", "useInterval", "useNow"]) {
    expect(typeof (kit as unknown as Record<string, unknown>)[name]).toBe("function");
  }
});

// --- the declarations -------------------------------------------------------

/** The kit entries that are React itself, not part of `import ... from "portyx"`. */
const REACT_PARTS = new Set(["React", "jsx", "jsxs", "Fragment"]);

test("WIDGET_KIT_DTS declares every kit export, and only kit exports", () => {
  expect(WIDGET_KIT_DTS).toContain('declare module "portyx"');
  const publicKit = Object.keys(widgetKit).filter((k) => !REACT_PARTS.has(k));
  expect(publicKit.length).toBeGreaterThanOrEqual(7);
  for (const name of publicKit) {
    expect(WIDGET_KIT_DTS).toMatch(new RegExp(`export (function|const) ${name}\\b`));
  }
  const declared = [...WIDGET_KIT_DTS.matchAll(/export (?:function|const) (\w+)/g)].map(
    (m) => m[1],
  );
  for (const name of declared) expect(publicKit).toContain(name);
  // The two prop and result types the daemon contract names.
  expect(WIDGET_KIT_DTS).toMatch(/export interface WidgetProps\b/);
  expect(WIDGET_KIT_DTS).toMatch(/export interface FetchJsonResult<T>/);
});

// --- hooks ------------------------------------------------------------------

const origFetch = globalThis.fetch;
const origSetInterval = globalThis.setInterval;
const origClearInterval = globalThis.clearInterval;
const origSetTimeout = globalThis.setTimeout;
const origClearTimeout = globalThis.clearTimeout;
const origNow = Date.now;
let fetchCalls: string[] = [];
let responder: () => Response = () => new Response("{}");
let intervals: { fn: () => void; ms: number; handle: unknown }[] = [];
let cleared: unknown[] = [];
let timeouts: { fn: () => void; ms: number; handle: unknown }[] = [];
let clock = 0;

/** Set `document.hidden` and tell the page, as a browser does when the tab changes. */
function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  fetchCalls = [];
  responder = () => new Response(JSON.stringify({ ok: true }));
  globalThis.fetch = ((url: string) => {
    fetchCalls.push(String(url));
    return Promise.resolve(responder());
  }) as unknown as typeof fetch;
  intervals = [];
  cleared = [];
  timeouts = [];
  clock = origNow();
  Date.now = () => clock;
  // Record every timer of 1 s or more (testing-library polls with a shorter one).
  globalThis.setInterval = ((fn: () => void, ms?: number) => {
    const handle = origSetInterval(fn, ms);
    if ((ms ?? 0) >= 1000) intervals.push({ fn, ms: ms ?? 0, handle });
    return handle;
  }) as unknown as typeof setInterval;
  globalThis.clearInterval = ((handle: never) => {
    cleared.push(handle);
    origClearInterval(handle);
  }) as unknown as typeof clearInterval;
  // The fetch hook chains timeouts: record the ones that kit.tsx sets, and let them run only when a
  // test calls them.
  globalThis.setTimeout = ((fn: () => void, ms?: number, ...rest: unknown[]) => {
    // Only timers that the kit itself sets: other code (query caches, other tests) sets long
    // timers too.
    if (!new Error().stack?.includes("widgets/kit.tsx")) return origSetTimeout(fn, ms, ...rest);
    const handle = origSetTimeout(() => {}, 0);
    timeouts.push({ fn, ms: ms ?? 0, handle });
    return handle;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = ((handle: never) => {
    cleared.push(handle);
    origClearTimeout(handle);
  }) as unknown as typeof clearTimeout;
});

afterEach(() => {
  for (const i of intervals) origClearInterval(i.handle as never);
  globalThis.fetch = origFetch;
  globalThis.setInterval = origSetInterval;
  globalThis.clearInterval = origClearInterval;
  globalThis.setTimeout = origSetTimeout;
  globalThis.clearTimeout = origClearTimeout;
  Date.now = origNow;
  setHidden(false);
});

/** The timeouts the fetch hook has planned and not cleared, as milliseconds. */
const pending = () => timeouts.filter((t) => !cleared.includes(t.handle)).map((t) => t.ms);
/** Run the newest planned timeout, as the clock would. */
const fireLast = () => {
  const t = timeouts.filter((x) => !cleared.includes(x.handle)).at(-1);
  if (!t) throw new Error("no timeout planned");
  cleared.push(t.handle);
  t.fn();
};

function inWidget(id: string) {
  return ({ children }: { children: ReactNode }) => (
    <WidgetIdContext.Provider value={id}>{children}</WidgetIdContext.Provider>
  );
}

test("useFetchJson calls the widget proxy with the encoded url and returns the JSON", async () => {
  const { result } = renderHook(
    () => useFetchJson<{ ok: boolean }>("https://api.example.com/p?a=1&b=2"),
    { wrapper: inWidget("my-widget") },
  );
  expect(result.current.loading).toBe(true);
  await waitFor(() => expect(result.current.data).toEqual({ ok: true }));
  expect(fetchCalls).toEqual([
    `/api/widgets/my-widget/fetch?url=${encodeURIComponent("https://api.example.com/p?a=1&b=2")}`,
  ]);
  expect(result.current.loading).toBe(false);
  expect(result.current.error).toBeNull();
  // Without `every` it fetches once and sets no timer.
  expect(intervals).toHaveLength(0);
  expect(timeouts).toHaveLength(0);
});

test("useFetchJson turns the { error, code } body into a plain sentence", async () => {
  responder = () =>
    new Response(
      JSON.stringify({ error: "This widget may not read evil.example.", code: "host_not_allowed" }),
      { status: 403 },
    );
  const { result } = renderHook(() => useFetchJson("https://evil.example/x"), {
    wrapper: inWidget("w"),
  });
  await waitFor(() => expect(result.current.error).toBe("This widget may not read evil.example."));
  expect(result.current.data).toBeNull();
  expect(result.current.loading).toBe(false);
});

test("useFetchJson gives a plain sentence when the network fails", async () => {
  globalThis.fetch = (() =>
    Promise.reject(new TypeError("Failed to fetch"))) as unknown as typeof fetch;
  const { result } = renderHook(() => useFetchJson("https://a.example/x"), {
    wrapper: inWidget("w"),
  });
  await waitFor(() => expect(result.current.error).toBe("Could not reach portyx."));
});

test("useFetchJson refresh fetches again", async () => {
  const { result } = renderHook(() => useFetchJson("https://a.example/x"), {
    wrapper: inWidget("w"),
  });
  await waitFor(() => expect(result.current.data).not.toBeNull());
  act(() => result.current.refresh());
  await waitFor(() => expect(fetchCalls).toHaveLength(2));
});

test("useFetchJson raises every below 15 seconds to 15 and keeps larger values", async () => {
  const fast = renderHook(() => useFetchJson("https://a.example/x", { every: 5 }), {
    wrapper: inWidget("w"),
  });
  await waitFor(() => expect(fast.result.current.data).not.toBeNull());
  await waitFor(() => expect(pending()).toEqual([15_000]));
  fast.unmount();
  timeouts = [];
  const slow = renderHook(() => useFetchJson("https://a.example/x", { every: 60 }), {
    wrapper: inWidget("w"),
  });
  await waitFor(() => expect(slow.result.current.data).not.toBeNull());
  await waitFor(() => expect(pending()).toEqual([60_000]));
});

test("useFetchJson refetches on each tick", async () => {
  const { result } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }), {
    wrapper: inWidget("w"),
  });
  await waitFor(() => expect(result.current.data).not.toBeNull());
  expect(fetchCalls).toHaveLength(1);
  await waitFor(() => expect(pending()).toEqual([30_000]));
  act(() => fireLast());
  await waitFor(() => expect(fetchCalls).toHaveLength(2));
  // The next one is planned after each fetch.
  await waitFor(() => expect(pending()).toEqual([30_000]));
});

test("useFetchJson stops its timer and ignores a late tick after unmount", async () => {
  const { result, unmount } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }), {
    wrapper: inWidget("w"),
  });
  await waitFor(() => expect(result.current.data).not.toBeNull());
  await waitFor(() => expect(pending()).toHaveLength(1));
  const tick = timeouts.at(-1);
  expect(tick).toBeDefined();
  unmount();
  expect(cleared).toContain(tick?.handle);
  const before = fetchCalls.length;
  // A tick that was already queued must not start a request after unmount.
  tick?.fn();
  await new Promise((r) => setTimeout(r, 10));
  expect(fetchCalls.length).toBe(before);
});

test("useInterval runs the latest fn each tick and clears on unmount", () => {
  const calls: string[] = [];
  const { rerender, unmount } = renderHook(
    ({ label }) => useInterval(() => calls.push(label), 2000),
    { initialProps: { label: "a" } },
  );
  expect(intervals.map((i) => i.ms)).toEqual([2000]);
  rerender({ label: "b" });
  intervals[0]?.fn();
  expect(calls).toEqual(["b"]);
  unmount();
  expect(cleared).toContain(intervals[0]?.handle);
});

test("useNow returns a Date and updates it on each tick", () => {
  const { result } = renderHook(() => useNow(5000));
  expect(result.current).toBeInstanceOf(Date);
  expect(intervals.map((i) => i.ms)).toEqual([5000]);
  const first = result.current;
  act(() => intervals[0]?.fn());
  expect(result.current).not.toBe(first);
});

// --- hidden tab and backoff --------------------------------------------------

test("useFetchJson plans no timer while the tab is hidden and fetches again on show when due", async () => {
  const { result } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }), {
    wrapper: inWidget("w"),
  });
  await waitFor(() => expect(result.current.data).not.toBeNull());
  await waitFor(() => expect(pending()).toEqual([30_000]));
  // The tab hides: the planned fetch is cancelled.
  act(() => setHidden(true));
  expect(pending()).toEqual([]);
  // 31 s later the tab shows: the last fetch is older than `every`, so it fetches at once.
  clock += 31_000;
  act(() => setHidden(false));
  await waitFor(() => expect(fetchCalls).toHaveLength(2));
  await waitFor(() => expect(pending()).toEqual([30_000]));
});

test("useFetchJson does not fetch on show when the last fetch is recent, it waits for the rest", async () => {
  const { result } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }), {
    wrapper: inWidget("w"),
  });
  await waitFor(() => expect(result.current.data).not.toBeNull());
  await waitFor(() => expect(pending()).toEqual([30_000]));
  act(() => setHidden(true));
  clock += 10_000;
  act(() => setHidden(false));
  await new Promise((r) => origSetTimeout(r, 10));
  expect(fetchCalls).toHaveLength(1);
  expect(pending()).toEqual([20_000]);
});

test("useFetchJson mounted in a hidden tab fetches once and plans no timer", async () => {
  setHidden(true);
  const { result } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }), {
    wrapper: inWidget("w"),
  });
  await waitFor(() => expect(result.current.data).not.toBeNull());
  await new Promise((r) => origSetTimeout(r, 10));
  expect(fetchCalls).toHaveLength(1);
  expect(pending()).toEqual([]);
});

test("useFetchJson doubles the wait after each failure up to 5 minutes and resets on success", async () => {
  responder = () => new Response(JSON.stringify({ error: "down" }), { status: 502 });
  const { result } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }), {
    wrapper: inWidget("w"),
  });
  const seen: number[] = [];
  for (let i = 0; i < 6; i++) {
    await waitFor(() => expect(pending()).toHaveLength(1));
    seen.push(pending()[0] as number);
    act(() => fireLast());
    await waitFor(() => expect(fetchCalls).toHaveLength(i + 2));
  }
  expect(seen).toEqual([60_000, 120_000, 240_000, 300_000, 300_000, 300_000]);
  expect(result.current.error).toBe("down");
  // One success: back to `every`.
  responder = () => new Response(JSON.stringify({ ok: true }));
  await waitFor(() => expect(pending()).toHaveLength(1));
  act(() => fireLast());
  await waitFor(() => expect(result.current.data).toEqual({ ok: true }));
  await waitFor(() => expect(pending()).toEqual([30_000]));
});

test("useFetchJson keeps the backoff when the tab shows again: it waits for the rest of the delay", async () => {
  responder = () => new Response(JSON.stringify({ error: "down" }), { status: 502 });
  renderHook(() => useFetchJson("https://a.example/x", { every: 30 }), { wrapper: inWidget("w") });
  // The first run failed: the next wait is 60 s, not 30 s.
  await waitFor(() => expect(pending()).toEqual([60_000]));
  act(() => setHidden(true));
  expect(pending()).toEqual([]);
  // 31 s later the tab shows: older than `every` (30 s), younger than the 60 s backoff.
  clock += 31_000;
  act(() => setHidden(false));
  await new Promise((r) => origSetTimeout(r, 10));
  expect(fetchCalls).toHaveLength(1);
  expect(pending()).toEqual([29_000]);
  // 61 s after the failed run the tab shows: the backoff is over, so it fetches at once.
  act(() => setHidden(true));
  clock += 30_000;
  act(() => setHidden(false));
  await waitFor(() => expect(fetchCalls).toHaveLength(2));
});

test("useFetchJson follows Retry-After on a rate_limited answer and does not count it as a failure", async () => {
  responder = () =>
    new Response(JSON.stringify({ error: "too many outside requests", code: "rate_limited" }), {
      status: 429,
      headers: { "retry-after": "90" },
    });
  const { result } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }), {
    wrapper: inWidget("w"),
  });
  await waitFor(() => expect(pending()).toEqual([90_000]));
  expect(result.current.error).toBe("too many outside requests");
  // Again, with no header: the wait stays `every`, it does not double (60 s) on a rate limit.
  responder = () =>
    new Response(JSON.stringify({ error: "slow down", code: "rate_limited" }), { status: 429 });
  act(() => fireLast());
  await waitFor(() => expect(fetchCalls).toHaveLength(2));
  await waitFor(() => expect(pending()).toEqual([30_000]));
  // A Retry-After under `every` never makes it faster than `every`.
  responder = () =>
    new Response(JSON.stringify({ error: "x", code: "rate_limited" }), {
      status: 429,
      headers: { "retry-after": "1" },
    });
  act(() => fireLast());
  await waitFor(() => expect(fetchCalls).toHaveLength(3));
  await waitFor(() => expect(pending()).toEqual([30_000]));
  // The rate limits left no failure behind: the first real failure waits 60 s.
  responder = () => new Response(JSON.stringify({ error: "down" }), { status: 502 });
  act(() => fireLast());
  await waitFor(() => expect(fetchCalls).toHaveLength(4));
  await waitFor(() => expect(pending()).toEqual([60_000]));
});

test("useInterval stops while the tab is hidden and runs once on show when the last run is old", () => {
  const calls: number[] = [];
  renderHook(() => useInterval(() => calls.push(1), 2000));
  expect(intervals).toHaveLength(1);
  act(() => setHidden(true));
  expect(cleared).toContain(intervals[0]?.handle);
  // Recent: the timer restarts and nothing runs at once.
  clock += 1000;
  act(() => setHidden(false));
  expect(calls).toHaveLength(0);
  expect(intervals).toHaveLength(2);
  act(() => setHidden(true));
  // Old: it runs once at once, and the timer restarts.
  clock += 5000;
  act(() => setHidden(false));
  expect(calls).toHaveLength(1);
  expect(intervals).toHaveLength(3);
});

test("useInterval mounted in a hidden tab sets no timer", () => {
  setHidden(true);
  renderHook(() => useInterval(() => {}, 2000));
  expect(intervals).toHaveLength(0);
});
