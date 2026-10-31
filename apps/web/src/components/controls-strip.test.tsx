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
  fireEvent.click(screen.getByLabelText("About Portyx"));
  const dialog = screen.getByRole("dialog", { name: "Portyx" });
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the control buttons are reachable by keyboard (no tabIndex -1)", () => {
  renderStrip();
  for (const name of ["Open settings", "About Portyx"]) {
    expect(screen.getByLabelText(name).tabIndex).not.toBe(-1);
  }
});
