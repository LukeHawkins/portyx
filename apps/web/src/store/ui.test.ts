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
