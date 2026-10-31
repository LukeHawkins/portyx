import { beforeEach, expect, test } from "bun:test";
import { useUiStore } from "./ui";

beforeEach(() => {
  localStorage.clear();
  useUiStore.setState({ theme: "dark" });
});

test("toggleTheme flips dark <-> light and persists the choice", () => {
  useUiStore.getState().toggleTheme();
  expect(useUiStore.getState().theme).toBe("light");
  expect(localStorage.getItem("portyx.theme")).toBe("light");

  useUiStore.getState().toggleTheme();
  expect(useUiStore.getState().theme).toBe("dark");
  expect(localStorage.getItem("portyx.theme")).toBe("dark");
});

test("setTheme sets and persists the given theme", () => {
  useUiStore.getState().setTheme("light");
  expect(useUiStore.getState().theme).toBe("light");
  expect(localStorage.getItem("portyx.theme")).toBe("light");
});

test("applySettings mirrors config settings into the store and the localStorage cache", () => {
  const accent = { accent: "oklch(0.64 0.2 10)", fg: "oklch(0.96 0.004 265)" };
  useUiStore.getState().applySettings({
    theme: "light",
    showShortcutLabels: false,
    showClockSweep: false,
    accentColor: accent,
  });
  const s = useUiStore.getState();
  expect([s.theme, s.showShortcutLabels, s.showClockSweep, s.accentColor]).toEqual([
    "light",
    false,
    false,
    accent,
  ]);
  expect(localStorage.getItem("portyx.showShortcutLabels")).toBe("false");
  expect(localStorage.getItem("portyx.showClockSweep")).toBe("false");
  expect(JSON.parse(localStorage.getItem("portyx.accentColor") ?? "null")).toEqual(accent);

  useUiStore.getState().applySettings({ ...s, accentColor: null });
  expect(localStorage.getItem("portyx.accentColor")).toBeNull();
});
