import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { act, cleanup, render, screen } from "@testing-library/react";
import { OfflineIndicator } from "@web/components/offline-indicator";
import { useUiStore } from "@web/store/ui";

afterEach(() => {
  cleanup();
  useUiStore.setState({ connected: true });
});

test("nothing shows while connected", () => {
  render(<OfflineIndicator />);
  expect(screen.queryByRole("status")).toBeNull();
});

test("a calm Reconnecting status appears when the stream drops and leaves when it returns", () => {
  render(<OfflineIndicator />);
  act(() => useUiStore.setState({ connected: false }));
  const pill = screen.getByRole("status");
  expect(pill.textContent).toBe("Reconnecting…");
  act(() => useUiStore.setState({ connected: true }));
  expect(screen.queryByRole("status")).toBeNull();
});

test("reduced motion removes the pill animation", () => {
  const css = readFileSync(new URL("../index.css", import.meta.url), "utf8");
  const block = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
  expect(css).toContain(".offline-pill {");
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^@]*?\.offline-pill,[\s\S]*?animation: none;/,
  );
  expect(block.length).toBeGreaterThan(0);
});
