import { afterEach, expect, test } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import { ClockSweep } from "@web/components/tiles/clock-tile";
import { useUiStore } from "@web/store/ui";

const realSetInterval = globalThis.setInterval;
const realClearInterval = globalThis.clearInterval;
afterEach(() => {
  cleanup();
  globalThis.setInterval = realSetInterval;
  globalThis.clearInterval = realClearInterval;
});

function setup(reduce: boolean) {
  const listeners: Array<() => void> = [];
  const mql = {
    matches: reduce,
    addEventListener: (_: string, fn: () => void) => listeners.push(fn),
    removeEventListener: () => {},
  };
  window.matchMedia = (() => mql) as unknown as typeof window.matchMedia;
  const calls = { raf: 0, intervals: [] as Array<number | undefined> };
  globalThis.requestAnimationFrame = (() => {
    calls.raf++;
    return 1;
  }) as unknown as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = (() => {}) as typeof cancelAnimationFrame;
  globalThis.setInterval = ((_fn: () => void, ms?: number) => {
    calls.intervals.push(ms);
    return 1;
  }) as unknown as typeof setInterval;
  globalThis.clearInterval = (() => {}) as typeof clearInterval;
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver;
  useUiStore.setState({ showClockSweep: true });
  return { calls, mql, listeners };
}

test("ClockSweep moves the hand once a second with a 1 s linear transition, never per frame", () => {
  const { calls } = setup(false);
  const { container } = render(<ClockSweep />);
  expect(calls.raf).toBe(0);
  expect(calls.intervals).toEqual([1000]);
  const hand = container.querySelector("div[style*='blur']") as HTMLElement;
  expect(hand.style.transition).toBe("transform 1000ms linear");
  expect(hand.style.transform).toMatch(/^rotate\(-?[\d.]+deg\) scaleX\(/);
});

test("ClockSweep starts no timer under prefers-reduced-motion", () => {
  const { calls } = setup(true);
  const { container } = render(<ClockSweep />);
  expect(calls.raf).toBe(0);
  expect(calls.intervals).toEqual([]);
  // Static state: the tick ring still shows, the moving hand does not.
  expect(container.querySelector("svg")).not.toBeNull();
  expect(container.querySelectorAll("div[style*='blur']").length).toBe(0);
});

test("ClockSweep reacts to a live prefers-reduced-motion change", () => {
  const { calls, mql, listeners } = setup(false);
  const { container } = render(<ClockSweep />);
  expect(container.querySelectorAll("div[style*='blur']").length).toBe(1);
  expect(calls.intervals.length).toBe(1);
  mql.matches = true;
  act(() => {
    for (const fn of listeners) fn();
  });
  expect(container.querySelectorAll("div[style*='blur']").length).toBe(0);
});

/** Mount the sweep with a controllable clock; returns the hand, the 1 s tick and the clock setter. */
function mountWithClock(startMs: number) {
  setup(false);
  let now = startMs;
  const realNow = Date.now;
  Date.now = () => now;
  let tick: () => void = () => {};
  globalThis.setInterval = ((fn: () => void) => {
    tick = fn;
    return 1;
  }) as unknown as typeof setInterval;
  const { container } = render(<ClockSweep />);
  const hand = container.querySelector("div[style*='blur']") as HTMLElement;
  const deg = () => Number(/rotate\((-?[\d.]+)deg\)/.exec(hand.style.transform)?.[1]);
  return {
    hand,
    deg,
    tick: () => tick(),
    set: (ms: number) => {
      now = ms;
    },
    restore: () => {
      Date.now = realNow;
    },
  };
}

test("the hand keeps turning forward across 12 o'clock and never spins back", () => {
  const minute = Math.floor(Date.now() / 60_000) * 60_000 + 60_000;
  const c = mountWithClock(minute - 10_000);
  try {
    const before = c.deg();
    c.set(minute - 500); // the next tick aims 0.5 s past the minute mark
    c.tick();
    expect(c.deg()).toBeGreaterThan(before);
    c.set(minute + 1500);
    c.tick();
    expect(c.deg()).toBeGreaterThan(before + 60);
  } finally {
    c.restore();
  }
});

test("returning to a hidden tab snaps the hand to the true position", () => {
  const start = Math.floor(Date.now() / 60_000) * 60_000 + 5_000;
  const c = mountWithClock(start);
  try {
    const before = c.deg();
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    c.set(start + 5 * 60_000 + 20_000); // timers were throttled: no tick ran for 5 min
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    document.dispatchEvent(new Event("visibilitychange"));
    // 5 min 21 s later (the glide aims one second ahead): about 1926 deg further on.
    expect(c.deg() - before).toBeGreaterThan(1800);
    expect(c.hand.style.transition).toBe("transform 1000ms linear");
  } finally {
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    c.restore();
  }
});

test("the clock and the temperature use lining digits, so no digit drops below the line", async () => {
  // Safari draws the clock in New York (lining digits). Browsers without ui-serif fall back
  // to Georgia, whose default digits are old-style: 3, 4, 5, 7 and 9 drop below the line.
  const { readFileSync } = await import("node:fs");
  const clock = readFileSync(new URL("./clock-tile.tsx", import.meta.url), "utf8");
  const weather = readFileSync(new URL("./weather-tile.tsx", import.meta.url), "utf8");
  expect(clock).toMatch(/clock-time[^"]*\blining-nums\b/);
  expect(weather).toMatch(/font-display text-4xl[^"]*\blining-nums\b/);
});
