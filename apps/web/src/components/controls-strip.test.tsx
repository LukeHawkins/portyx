import { afterEach, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ControlsStrip } from "./controls-strip";

// Vite injects this at build time.
(globalThis as { __APP_VERSION__?: string }).__APP_VERSION__ = "test";

afterEach(cleanup);

function renderStrip() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ControlsStrip onSettingsOpen={() => {}} />
    </QueryClientProvider>,
  );
}

test("About opens a dialog and Escape closes it", () => {
  renderStrip();
  fireEvent.click(screen.getByLabelText("About portyx"));
  const dialog = screen.getByRole("dialog", { name: "portyx" });
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the control buttons are reachable by keyboard (no tabIndex -1)", () => {
  renderStrip();
  for (const name of ["Open settings", "About portyx"]) {
    expect(screen.getByLabelText(name).tabIndex).not.toBe(-1);
  }
});

test("About text is plain, with the new description and 3 external links", () => {
  renderStrip();
  fireEvent.click(screen.getByLabelText("About portyx"));
  const dialog = screen.getByRole("dialog", { name: "portyx" });
  const text = dialog.textContent ?? "";
  expect(text).toContain("Your homepage, made by asking.");
  expect(text).toContain("No account, no tracking.");
  expect(text).not.toMatch(/[\u2013\u2014]/);
  const hrefs: Record<string, string> = {
    "lukehawkins.eu ↗": "https://lukehawkins.eu",
    "GitHub ↗": "https://github.com/LukeHawkins/portyx",
    "MIT licence ↗": "https://github.com/LukeHawkins/portyx/blob/main/LICENSE",
  };
  for (const [name, href] of Object.entries(hrefs)) {
    const a = screen.getByRole("link", { name });
    expect(a.getAttribute("href")).toBe(href);
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    expect(a.tabIndex).not.toBe(-1);
  }
});

test("About shows the brand lockup with the accessible name portyx and the version", () => {
  renderStrip();
  fireEvent.click(screen.getByLabelText("About portyx"));
  const dialog = screen.getByRole("dialog", { name: "portyx" });
  const lockup = screen.getByRole("img", { name: "portyx" });
  expect(dialog.contains(lockup)).toBe(true);
  expect(lockup.innerHTML).toContain("#FF5A1F");
  expect(dialog.textContent).toContain("version test");
});
