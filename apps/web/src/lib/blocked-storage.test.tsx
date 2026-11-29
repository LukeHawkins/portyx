import { afterEach, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { useHiddenTiles } from "@web/lib/use-look";
import { useUiStore } from "@web/store/ui";
import type { ReactNode } from "react";

const real = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
afterEach(() => {
  if (real) Object.defineProperty(globalThis, "localStorage", real);
});

/** A localStorage that throws on every call, as a browser with blocked storage does. */
function block() {
  const boom = () => {
    throw new DOMException("blocked", "SecurityError");
  };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: boom, setItem: boom, removeItem: boom },
  });
}

test("blocked storage does not break the look hook or the UI store", () => {
  block();
  const qc = new QueryClient();
  qc.setQueryData(["config"], { settings: { hiddenTiles: ["weather"] } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useHiddenTiles(), { wrapper });
  expect([...result.current]).toEqual(["weather"]);
  expect(() => useUiStore.getState().setShowClockSweep(true)).not.toThrow();
});
