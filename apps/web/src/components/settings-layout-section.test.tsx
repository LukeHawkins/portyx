import { afterEach, expect, mock, test } from "bun:test";
import type { PortyxConfig } from "@shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SettingsLayoutSection } from "@web/components/settings-layout-section";

afterEach(cleanup);

const cfg = (hiddenTiles?: string[]) =>
  ({ settings: hiddenTiles ? { hiddenTiles } : {} }) as unknown as PortyxConfig;

function setup(hiddenTiles?: string[]) {
  const onPatch = mock((_: unknown) => {});
  render(<SettingsLayoutSection configData={cfg(hiddenTiles)} onPatch={onPatch} />);
  return onPatch;
}
const look = (name: RegExp) => screen.getByRole("button", { name });
const NAMES = ["To do", "Localhost", "Quick Launch", "Weather", "Now Playing", "Shortcuts"];

test("shows the three looks and six labelled switches", () => {
  setup();
  for (const n of [/^Calm/, /^Balanced/, /^Full/]) expect(look(n)).toBeTruthy();
  for (const n of NAMES) expect(screen.getByRole("button", { name: n })).toBeTruthy();
});

test("no list means Full: Full is pressed and every switch is on", () => {
  setup();
  expect(look(/^Full/).getAttribute("aria-pressed")).toBe("true");
  for (const n of NAMES) {
    expect(screen.getByRole("button", { name: n }).getAttribute("aria-pressed")).toBe("true");
  }
});

test("picking a look saves its list", () => {
  const onPatch = setup();
  fireEvent.click(look(/^Calm/));
  expect(onPatch).toHaveBeenLastCalledWith({
    hiddenTiles: ["todo", "localhost", "quick-launch", "weather", "now-playing", "shortcuts"],
  });
  fireEvent.click(look(/^Balanced/));
  expect(onPatch).toHaveBeenLastCalledWith({
    hiddenTiles: ["localhost", "now-playing", "quick-launch"],
  });
});

test("Balanced shows its switches and no look is wrongly pressed", () => {
  setup(["localhost", "now-playing", "quick-launch"]);
  expect(look(/^Balanced/).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "To do" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "Localhost" }).getAttribute("aria-pressed")).toBe(
    "false",
  );
});

test("a switch saves the list in the fixed order", () => {
  const onPatch = mock((_: unknown) => {});
  const view = render(<SettingsLayoutSection configData={cfg(["shortcuts"])} onPatch={onPatch} />);
  fireEvent.click(screen.getByRole("button", { name: "To do" }));
  expect(onPatch).toHaveBeenLastCalledWith({ hiddenTiles: ["todo", "shortcuts"] });
  // The saved list arrives, then the next switch is clicked.
  view.rerender(
    <SettingsLayoutSection configData={cfg(["todo", "shortcuts"])} onPatch={onPatch} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Shortcuts" }));
  expect(onPatch).toHaveBeenLastCalledWith({ hiddenTiles: ["todo"] });
});

test("a list that matches no look shows Custom and presses no look", () => {
  setup(["weather"]);
  expect(screen.getByText(/Custom: your own mix/)).toBeTruthy();
  for (const n of [/^Calm/, /^Balanced/, /^Full/]) {
    expect(look(n).getAttribute("aria-pressed")).toBe("false");
  }
});

test("a switch order that is not the look order still matches the look", () => {
  setup(["now-playing", "quick-launch", "localhost"]);
  expect(look(/^Balanced/).getAttribute("aria-pressed")).toBe("true");
});

test("two quick switch clicks: the second builds on the first, not on the old saved list", () => {
  const onPatch = setup(["shortcuts"]);
  fireEvent.click(screen.getByRole("button", { name: "To do" }));
  fireEvent.click(screen.getByRole("button", { name: "Weather" }));
  expect(onPatch.mock.calls[0][0]).toEqual({ hiddenTiles: ["todo", "shortcuts"] });
  expect(onPatch.mock.calls[1][0]).toEqual({ hiddenTiles: ["todo", "weather", "shortcuts"] });
});
