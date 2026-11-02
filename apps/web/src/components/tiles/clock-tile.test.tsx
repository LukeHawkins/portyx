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
