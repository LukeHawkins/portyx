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
let fetchCalls: string[] = [];
let responder: () => Response = () => new Response("{}");
let intervals: { fn: () => void; ms: number; handle: unknown }[] = [];
let cleared: unknown[] = [];

beforeEach(() => {
  fetchCalls = [];
  responder = () => new Response(JSON.stringify({ ok: true }));
  globalThis.fetch = ((url: string) => {
    fetchCalls.push(String(url));
    return Promise.resolve(responder());
  }) as unknown as typeof fetch;
  intervals = [];
  cleared = [];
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
});

afterEach(() => {
  for (const i of intervals) origClearInterval(i.handle as never);
  globalThis.fetch = origFetch;
  globalThis.setInterval = origSetInterval;
  globalThis.clearInterval = origClearInterval;
});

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
  expect(intervals.map((i) => i.ms)).toEqual([15_000]);
  fast.unmount();
  intervals = [];
  const slow = renderHook(() => useFetchJson("https://a.example/x", { every: 60 }), {
    wrapper: inWidget("w"),
  });
  await waitFor(() => expect(slow.result.current.data).not.toBeNull());
  expect(intervals.map((i) => i.ms)).toEqual([60_000]);
});

test("useFetchJson refetches on each tick", async () => {
  const { result } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }), {
    wrapper: inWidget("w"),
  });
  await waitFor(() => expect(result.current.data).not.toBeNull());
  expect(fetchCalls).toHaveLength(1);
  act(() => intervals[0]?.fn());
  await waitFor(() => expect(fetchCalls).toHaveLength(2));
});

test("useFetchJson stops its timer and ignores a late tick after unmount", async () => {
  const { result, unmount } = renderHook(() => useFetchJson("https://a.example/x", { every: 30 }), {
    wrapper: inWidget("w"),
  });
  await waitFor(() => expect(result.current.data).not.toBeNull());
  const tick = intervals[0];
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
