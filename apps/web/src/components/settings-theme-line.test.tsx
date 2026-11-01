import { afterEach, expect, test } from "bun:test";
import type { ThemeState } from "@shared";
import { cleanup, render, screen } from "@testing-library/react";
import { ThemeLineView } from "@web/components/settings-theme-line";

afterEach(cleanup);

const base: ThemeState = {
  path: "/Users/u/.config/portyx/theme.css",
  exists: true,
  version: "a",
  error: null,
};

test("shows active and the path", () => {
  render(<ThemeLineView state={base} />);
  expect(screen.getByText(/Custom theme: active/)).toBeTruthy();
  expect(screen.getByText(base.path)).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("shows none when there is no file", () => {
  render(<ThemeLineView state={{ ...base, exists: false, version: null }} />);
  expect(screen.getByText(/Custom theme: none/)).toBeTruthy();
});

test("shows the error", () => {
  render(
    <ThemeLineView
      state={{ ...base, exists: false, version: null, error: "File is too large." }}
    />,
  );
  expect(screen.getByRole("alert").textContent).toBe("File is too large.");
});
