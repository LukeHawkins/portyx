import { afterEach, expect, test } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import { ClockSweep } from "@web/components/tiles/clock-tile";
import { useUiStore } from "@web/store/ui";

afterEach(cleanup);

function setup(reduce: boolean) {
  const listeners: Array<() => void> = [];
  const mql = {
    matches: reduce,
    addEventListener: (_: string, fn: () => void) => listeners.push(fn),
    removeEventListener: () => {},
  };
  window.matchMedia = (() => mql) as unknown as typeof window.matchMedia;
  const calls = { raf: 0 };
  globalThis.requestAnimationFrame = (() => {
    calls.raf++;
    return 1;
  }) as unknown as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = (() => {}) as typeof cancelAnimationFrame;
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver;
  useUiStore.setState({ showClockSweep: true });
  return { calls, mql, listeners };
}

test("ClockSweep runs the rAF loop when motion is allowed", () => {
  const { calls } = setup(false);
  render(<ClockSweep />);
  expect(calls.raf).toBeGreaterThan(0);
});

test("ClockSweep does not run the rAF loop under prefers-reduced-motion", () => {
  const { calls } = setup(true);
  const { container } = render(<ClockSweep />);
  expect(calls.raf).toBe(0);
  // Static state: the tick ring still shows, the moving hand does not.
  expect(container.querySelector("svg")).not.toBeNull();
  expect(container.querySelectorAll("div[style*='blur']").length).toBe(0);
});

test("ClockSweep reacts to a live prefers-reduced-motion change", () => {
  const { calls, mql, listeners } = setup(false);
  const { container } = render(<ClockSweep />);
  expect(container.querySelectorAll("div[style*='blur']").length).toBe(1);
  mql.matches = true;
  act(() => {
    for (const fn of listeners) fn();
  });
  expect(container.querySelectorAll("div[style*='blur']").length).toBe(0);
  expect(calls.raf).toBeGreaterThan(0);
});
