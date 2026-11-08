import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { WIDGET_KIT_DTS } from "@shared";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { type FetchReply, onHostMessage, resetFrameBridge } from "@web/widgets/frame-bridge";
import {
  Button,
  FrameBoundary,
  List,
  Muted,
  REACT_API_NAMES,
  Stat,
  useFetchJson,
  useInterval,
  useNow,
  widgetKit,
} from "@web/widgets/kit";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";

afterEach(cleanup);

// --- the kit components -----------------------------------------------------

/** Every message the kit posts to the page, in order. */
let posted: Record<string, unknown>[] = [];
/** What the page answers to a `fetch` message; the test sets it. */
let responder: () => FetchReply = () => ({ ok: true, status: 200, data: { ok: true } });

/** Deliver one message to the frame, as the page does (`source` is the parent window). */
function fromPage(data: unknown) {
  window.dispatchEvent(new MessageEvent("message", { data, source: window.parent }));
}

/** Set the hidden flag the page tells the frame, as it does when the tab changes. */
function setHidden(hidden: boolean) {
  // The runtime starts listening to the page at boot; a test does it here.
  onHostMessage(() => {});
  fromPage({ type: "visibility", hidden });
}

beforeEach(() => {
  posted = [];
  // The frame posts to its parent. Here the parent is the test: it records every message and
  // answers `fetch` the way the page does.
  spyOn(window.parent, "postMessage").mockImplementation(((message: Record<string, unknown>) => {
    posted.push(message);
    if (message.type === "fetch") {
      const reply = responder();
      queueMicrotask(() => fromPage({ type: "fetch-result", reqId: message.reqId, ...reply }));
    }
  }) as never);
});

afterEach(() => {
  resetFrameBridge();
});

/** The urls of the `fetch` messages posted so far. */
const fetchCalls = () => posted.filter((m) => m.type === "fetch").map((m) => String(m.url));

// --- the kit components -----------------------------------------------------

test("Stat shows the label, the value and the optional sub line", () => {
  render(<Stat label="BTC" value="64,210" sub="up 2%" />);
  expect(screen.getByText("BTC")).toBeTruthy();
  expect(screen.getByText("64,210").style.fontFamily).toBe("var(--font-display)");
  expect(screen.getByText("up 2%")).toBeTruthy();
});

test("Stat without sub renders no sub line", () => {
  const { container } = render(<Stat label="Users" value={42} />);
  expect(container.querySelectorAll("span")).toHaveLength(2);
});

test("every kit component styles itself with inline styles that read the theme tokens", () => {
  const { container } = render(
    <>
      <Stat label="L" value="V" sub="S" />
      <List items={[{ label: "Row", value: "1" }]} />
      <Button onClick={() => {}}>Go</Button>
      <Muted>note</Muted>
    </>,
  );
  expect(container.querySelector("[class]")).toBeNull();
  const css = [...container.querySelectorAll("[style]")].map((el) => el.getAttribute("style"));
  for (const token of ["--foreground", "--muted-foreground", "--border", "--font-display"]) {
    expect(css.join(" ")).toContain(`var(${token})`);
  }
});

test("List renders a row per item with its value", () => {
  render(<List items={[{ label: "One", value: "1" }, { label: "Two" }]} />);
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByText("One")).toBeTruthy();
  expect(screen.getByText("1")).toBeTruthy();
});

test("List asks the page to open an https href: a click posts open and navigates nowhere", () => {
  render(<List items={[{ label: "Docs", href: "https://example.com/a" }]} />);
  const link = screen.getByRole("link", { name: /Docs/ });
  expect(link.getAttribute("href")).toBe("https://example.com/a");
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  // The frame has no popups: it never relies on `target`.
  expect(link.getAttribute("target")).toBeNull();
  const notPrevented = fireEvent.click(link);
  expect(notPrevented).toBe(false);
  expect(posted).toEqual([{ type: "open", url: "https://example.com/a" }]);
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
  fireEvent.click(screen.getByText("Bad"));
  expect(posted).toEqual([]);
});

test("Button calls onClick, has a pointer cursor and shows a focus ring on keyboard focus", () => {
  let clicks = 0;
  render(<Button onClick={() => clicks++}>Refresh</Button>);
  const button = screen.getByRole("button", { name: "Refresh" });
  fireEvent.click(button);
  expect(clicks).toBe(1);
  expect(button.style.cursor).toBe("pointer");
  expect(button.style.boxShadow).toBe("none");
  // happy-dom does not know :focus-visible: say the focus came from the keyboard.
  spyOn(button, "matches").mockReturnValue(true);
  fireEvent.focus(button);
  expect(button.style.boxShadow).toContain("var(--foreground)");
  fireEvent.blur(button);
  expect(button.style.boxShadow).toBe("none");
});

test("Muted renders small muted text", () => {
  render(<Muted>Nothing yet</Muted>);
  expect(screen.getByText("Nothing yet").style.color).toBe("var(--muted-foreground)");
});

test("a widget that throws while it renders shows its message with a Retry, the frame survives", () => {
  const err = spyOn(console, "error").mockImplementation(() => {});
  let broken = true;
  function Flaky() {
    if (broken) throw new Error("x is not a function");
    return <p>recovered</p>;
  }
  render(
    <FrameBoundary>
      <Flaky />
    </FrameBoundary>,
  );
  expect(screen.getByRole("alert").textContent).toContain("x is not a function");
  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(screen.getByText("recovered")).toBeTruthy();
  err.mockRestore();
});

// --- the kit on the window --------------------------------------------------

test("the kit holds React, the jsx runtime and the public kit; React has exactly the contract names", () => {
  const kit = widgetKit;
  expect(kit.jsx).toBe(jsxRuntime.jsx);
  expect(kit.jsxs).toBe(jsxRuntime.jsxs);
  expect(kit.Fragment).toBe(React.Fragment);
  expect(kit.React.useState).toBe(React.useState);
  expect(kit.React.default.useState).toBe(React.useState);
  for (const name of ["Stat", "List", "Button", "Muted", "useFetchJson", "useInterval", "useNow"]) {
    expect(typeof (kit as unknown as Record<string, unknown>)[name]).toBe("function");
  }
  // The names `import ... from "react"` gives a widget. The daemon compiler's list must equal this.
  expect(REACT_API_NAMES).toEqual([
    "Children",
    "Component",
    "Fragment",
    "PureComponent",
    "StrictMode",
    "cloneElement",
    "createContext",
    "createElement",
    "createRef",
    "forwardRef",
    "isValidElement",
    "memo",
    "startTransition",
    "useCallback",
    "useContext",
    "useDebugValue",
    "useDeferredValue",
    "useEffect",
    "useId",
    "useImperativeHandle",
    "useInsertionEffect",
    "useLayoutEffect",
    "useMemo",
    "useReducer",
    "useRef",
    "useState",
    "useSyncExternalStore",
    "useTransition",
    "version",
  ]);
  expect(Object.keys(kit.React).filter((k) => k !== "default")).toHaveLength(
    REACT_API_NAMES.length,
  );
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

const origSetInterval = globalThis.setInterval;
const origClearInterval = globalThis.clearInterval;
const origSetTimeout = globalThis.setTimeout;
const origClearTimeout = globalThis.clearTimeout;
const origNow = Date.now;
let intervals: { fn: () => void; ms: number; handle: unknown }[] = [];
let cleared: unknown[] = [];
let timeouts: { fn: () => void; ms: number; handle: unknown }[] = [];
let clock = 0;

beforeEach(() => {
  responder = () => ({ ok: true, status: 200, data: { ok: true } });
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
  globalThis.setInterval = origSetInterval;
  globalThis.clearInterval = origClearInterval;
  globalThis.setTimeout = origSetTimeout;
  globalThis.clearTimeout = origClearTimeout;
  Date.now = origNow;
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

test("useFetchJson posts a fetch message with the url and returns the JSON from the answer", async () => {
  const { result } = renderHook(() =>
    useFetchJson<{ ok: boolean }>("https://api.example.com/p?a=1&b=2"),
  );
  expect(result.current.loading).toBe(true);
  await waitFor(() => expect(result.current.data).toEqual({ ok: true }));
  // The frame has no network and never builds a proxy address: it sends the url, the page adds the id.
  expect(posted).toEqual([{ type: "fetch", reqId: 1, url: "https://api.example.com/p?a=1&b=2" }]);
  expect(result.current.loading).toBe(false);
  expect(result.current.error).toBeNull();
  // Without `every` it fetches once and sets no timer.
  expect(intervals).toHaveLength(0);
  expect(timeouts).toHaveLength(0);
});

test("useFetchJson shows the error sentence of a failed answer and keeps data null", async () => {
  responder = () => ({
    ok: false,
    status: 403,
    error: "This widget may not read evil.example.",
  });
  const { result } = renderHook(() => useFetchJson("https://evil.example/x"));
  await waitFor(() => expect(result.current.error).toBe("This widget may not read evil.example."));
  expect(result.current.data).toBeNull();
  expect(result.current.loading).toBe(false);
});

test("useFetchJson gives a plain sentence when the answer has no error text", async () => {
  responder = () => ({ ok: false, status: 502 });
  const { result } = renderHook(() => useFetchJson("https://a.example/x"));
  await waitFor(() =>
    expect(result.current.error).toBe("The data could not be loaded (status 502)."),
  );
});

test("useFetchJson ignores an answer for another request and one that is not from the page", async () => {
  responder = () => ({ ok: true, status: 200, data: { ok: true } });
  const { result } = renderHook(() => useFetchJson("https://a.example/x"));
  // A forged answer for a request id that nobody asked for changes nothing.
  act(() =>
    fromPage({ type: "fetch-result", reqId: 999, ok: true, status: 200, data: { bad: 1 } }),
  );
  // A message with the right id from another window is dropped.
  window.dispatchEvent(
    new MessageEvent("message", {
      data: { type: "fetch-result", reqId: 1, ok: true, status: 200, data: { bad: 2 } },
      source: null,
    }),
  );
  await waitFor(() => expect(result.current.data).toEqual({ ok: true }));
});

test("useFetchJson refresh fetches again", async () => {
  const { result } = renderHook(() => useFetchJson("https://a.example/x"));
  await waitFor(() => expect(result.current.data).not.toBeNull());
  act(() => result.current.refresh());
  await waitFor(() => expect(fetchCalls()).toHaveLength(2));
});

test("useFetchJson raises every below 15 seconds to 15 and keeps larger values", async () => {
  const fast = renderHook(() => useFetchJson("https://a.example/x", { every: 5 }));
  await waitFor(() => expect(fast.result.current.data).not.toBeNull());
  await waitFor(() => expect(pending()).toEqual([15_000]));
  fast.unmount();
  timeouts = [];
  const slow = renderHook(() => useFetchJson("https://a.example/x", { every: 60 }));
  await waitFor(() => expect(slow.result.current.data).not.toBeNull());
  await waitFor(() => expect(pending()).toEqual([60_000]));
});

test("useFetchJson refetches on each tick", async () => {
  const { result } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }));
  await waitFor(() => expect(result.current.data).not.toBeNull());
  expect(fetchCalls()).toHaveLength(1);
  await waitFor(() => expect(pending()).toEqual([30_000]));
  act(() => fireLast());
  await waitFor(() => expect(fetchCalls()).toHaveLength(2));
  // The next one is planned after each fetch.
  await waitFor(() => expect(pending()).toEqual([30_000]));
});

test("useFetchJson stops its timer and ignores a late tick after unmount", async () => {
  const { result, unmount } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }));
  await waitFor(() => expect(result.current.data).not.toBeNull());
  await waitFor(() => expect(pending()).toHaveLength(1));
  const tick = timeouts.at(-1);
  expect(tick).toBeDefined();
  unmount();
  expect(cleared).toContain(tick?.handle);
  const before = fetchCalls().length;
  // A tick that was already queued must not start a request after unmount.
  tick?.fn();
  await new Promise((r) => setTimeout(r, 10));
  expect(fetchCalls().length).toBe(before);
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
  const { result } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }));
  await waitFor(() => expect(result.current.data).not.toBeNull());
  await waitFor(() => expect(pending()).toEqual([30_000]));
  // The tab hides: the planned fetch is cancelled.
  act(() => setHidden(true));
  expect(pending()).toEqual([]);
  // 31 s later the tab shows: the last fetch is older than `every`, so it fetches at once.
  clock += 31_000;
  act(() => setHidden(false));
  await waitFor(() => expect(fetchCalls()).toHaveLength(2));
  await waitFor(() => expect(pending()).toEqual([30_000]));
});

test("useFetchJson does not fetch on show when the last fetch is recent, it waits for the rest", async () => {
  const { result } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }));
  await waitFor(() => expect(result.current.data).not.toBeNull());
  await waitFor(() => expect(pending()).toEqual([30_000]));
  act(() => setHidden(true));
  clock += 10_000;
  act(() => setHidden(false));
  await new Promise((r) => origSetTimeout(r, 10));
  expect(fetchCalls()).toHaveLength(1);
  expect(pending()).toEqual([20_000]);
});

test("useFetchJson mounted in a hidden tab fetches once and plans no timer", async () => {
  setHidden(true);
  const { result } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }));
  await waitFor(() => expect(result.current.data).not.toBeNull());
  await new Promise((r) => origSetTimeout(r, 10));
  expect(fetchCalls()).toHaveLength(1);
  expect(pending()).toEqual([]);
});

test("useFetchJson doubles the wait after each failure up to 5 minutes and resets on success", async () => {
  responder = () => ({ ok: false, status: 502, error: "down" });
  const { result } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }));
  const seen: number[] = [];
  for (let i = 0; i < 6; i++) {
    await waitFor(() => expect(pending()).toHaveLength(1));
    seen.push(pending()[0] as number);
    act(() => fireLast());
    await waitFor(() => expect(fetchCalls()).toHaveLength(i + 2));
  }
  expect(seen).toEqual([60_000, 120_000, 240_000, 300_000, 300_000, 300_000]);
  expect(result.current.error).toBe("down");
  // One success: back to `every`.
  responder = () => ({ ok: true, status: 200, data: { ok: true } });
  await waitFor(() => expect(pending()).toHaveLength(1));
  act(() => fireLast());
  await waitFor(() => expect(result.current.data).toEqual({ ok: true }));
  await waitFor(() => expect(pending()).toEqual([30_000]));
});

test("useFetchJson keeps the backoff when the tab shows again: it waits for the rest of the delay", async () => {
  responder = () => ({ ok: false, status: 502, error: "down" });
  renderHook(() => useFetchJson("https://a.example/x", { every: 30 }));
  // The first run failed: the next wait is 60 s, not 30 s.
  await waitFor(() => expect(pending()).toEqual([60_000]));
  act(() => setHidden(true));
  expect(pending()).toEqual([]);
  // 31 s later the tab shows: older than `every` (30 s), younger than the 60 s backoff.
  clock += 31_000;
  act(() => setHidden(false));
  await new Promise((r) => origSetTimeout(r, 10));
  expect(fetchCalls()).toHaveLength(1);
  expect(pending()).toEqual([29_000]);
  // 61 s after the failed run the tab shows: the backoff is over, so it fetches at once.
  act(() => setHidden(true));
  clock += 30_000;
  act(() => setHidden(false));
  await waitFor(() => expect(fetchCalls()).toHaveLength(2));
});

test("useFetchJson follows Retry-After on a rate_limited answer and does not count it as a failure", async () => {
  responder = () => ({
    ok: false,
    status: 429,
    error: "too many outside requests",
    retryAfter: 90,
  });
  const { result } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }));
  await waitFor(() => expect(pending()).toEqual([90_000]));
  expect(result.current.error).toBe("too many outside requests");
  // Again, with no header: the wait stays `every`, it does not double (60 s) on a rate limit.
  responder = () => ({ ok: false, status: 429, error: "slow down", retryAfter: 0 });
  act(() => fireLast());
  await waitFor(() => expect(fetchCalls()).toHaveLength(2));
  await waitFor(() => expect(pending()).toEqual([30_000]));
  // A Retry-After under `every` never makes it faster than `every`.
  responder = () => ({ ok: false, status: 429, error: "x", retryAfter: 1 });
  act(() => fireLast());
  await waitFor(() => expect(fetchCalls()).toHaveLength(3));
  await waitFor(() => expect(pending()).toEqual([30_000]));
  // The rate limits left no failure behind: the first real failure waits 60 s.
  responder = () => ({ ok: false, status: 502, error: "down" });
  act(() => fireLast());
  await waitFor(() => expect(fetchCalls()).toHaveLength(4));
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
