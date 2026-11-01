import { expect, test } from "bun:test";
import { normalizeTabPriority } from "@shared";

test("normalizeTabPriority is null for a non-array", () => {
  for (const bad of [undefined, null, "search", { 0: "search" }, 3]) {
    expect(normalizeTabPriority(bad)).toBeNull();
  }
});

test("normalizeTabPriority keeps known targets in order, without duplicates", () => {
  expect(normalizeTabPriority(["todos", "weather", "search", "todos", 7, null])).toEqual([
    "todos",
    "search",
  ]);
  expect(normalizeTabPriority([])).toEqual([]);
  expect(normalizeTabPriority(["nope"])).toEqual([]);
});
