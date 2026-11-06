import { afterEach, expect, spyOn, test } from "bun:test";
import type { ThemeState } from "@shared";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ThemeLineView } from "@web/components/settings-theme-line";

afterEach(cleanup);

const base: ThemeState = {
  path: "/Users/u/.config/portyx/theme.css",
  exists: true,
  version: "a",
  error: null,
};

test("shows active and hides the path until asked", () => {
  render(<ThemeLineView state={base} />);
  expect(screen.getByText(/Custom theme: active/)).toBeTruthy();
  expect(screen.queryByText(base.path)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show file location" }));
  expect(screen.getByText(base.path)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Hide file location" }));
  expect(screen.queryByText(base.path)).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("shows none when there is no file", () => {
  render(<ThemeLineView state={{ ...base, exists: false, version: null }} />);
  expect(
    screen.getByText(/Custom theme: none\. Add a theme\.css to restyle portyx\./),
  ).toBeTruthy();
});

test("shows the error", () => {
  render(
    <ThemeLineView
      state={{ ...base, exists: false, version: null, error: "File is too large." }}
    />,
  );
  expect(screen.getByRole("alert").textContent).toBe("File is too large.");
});

test("Open folder posts to the reveal route", async () => {
  const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(null, { status: 204 }),
  );
  try {
    render(<ThemeLineView state={base} />);
    fireEvent.click(screen.getByRole("button", { name: "Open folder" }));
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/theme/reveal");
    expect(init.method).toBe("POST");
    expect(screen.queryByRole("alert")).toBeNull();
  } finally {
    fetchSpy.mockRestore();
  }
});

test("Open folder shows an inline error when the call fails", async () => {
  const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ error: "could not open the theme folder" }), { status: 500 }),
  );
  try {
    render(<ThemeLineView state={base} />);
    fireEvent.click(screen.getByRole("button", { name: "Open folder" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("could not open the theme folder"),
    );
  } finally {
    fetchSpy.mockRestore();
  }
});
