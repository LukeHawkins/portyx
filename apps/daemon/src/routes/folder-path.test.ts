import { expect, test } from "bun:test";
import { isAbsoluteFolderPath } from "@shared";

test("accepts absolute paths", () => {
  for (const p of ["/", "/Users/me/Pictures", "/a/b.c/..d/e..", "/a//b", "/a/b/"]) {
    expect(isAbsoluteFolderPath(p)).toBe(true);
  }
  expect(isAbsoluteFolderPath(`/${"a".repeat(1023)}`)).toBe(true);
});

test("refuses relative, empty, NUL, long and .. paths", () => {
  for (const p of [
    "",
    "relative/x",
    "~/x",
    "/a/../b",
    "/..",
    "/a/..",
    "/a\0b",
    `/${"a".repeat(1024)}`,
  ]) {
    expect(isAbsoluteFolderPath(p)).toBe(false);
  }
});
