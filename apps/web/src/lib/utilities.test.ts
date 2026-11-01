import { afterEach, expect, test } from "bun:test";
import { aiAvailableNow, isAiAvailable, setAiAvailableOverride } from "@web/lib/use-ai-available";
import { availableUtilities, BUILTIN_UTILITIES, visibleShortcuts } from "@web/lib/utilities";
import { useUiStore } from "@web/store/ui";

afterEach(() => {
  setAiAvailableOverride(null);
  useUiStore.setState({ openModal: null });
});

test("both built-in tools need AI", () => {
  expect(BUILTIN_UTILITIES.every((u) => u.requires === "ai")).toBe(true);
});

test("isAiAvailable is true only for a non-empty token", () => {
  expect(isAiAvailable("")).toBe(false);
  expect(isAiAvailable("  ")).toBe(false);
  expect(isAiAvailable("tok")).toBe(true);
});

test("availableUtilities drops AI tools without AI", () => {
  expect(availableUtilities(false)).toEqual([]);
  expect(availableUtilities(true).length).toBe(BUILTIN_UTILITIES.length);
});

test("visibleShortcuts hides unavailable tools only, without touching the input", () => {
  const list = [
    { kind: "utility" as const, target: "assistant" },
    { kind: "url" as const, target: "https://a.test" },
    { kind: "utility" as const, target: "unknown-tool" },
  ];
  expect(visibleShortcuts(list, false)).toEqual([list[1], list[2]]);
  expect(visibleShortcuts(list, true)).toEqual(list);
  expect(list.length).toBe(3);
});

test("opening an unavailable tool by id does nothing", () => {
  setAiAvailableOverride(false);
  expect(aiAvailableNow()).toBe(false);
  useUiStore.getState().openModalById("assistant");
  expect(useUiStore.getState().openModal).toBeNull();
  setAiAvailableOverride(true);
  useUiStore.getState().openModalById("assistant");
  expect(useUiStore.getState().openModal).toBe("assistant");
});
