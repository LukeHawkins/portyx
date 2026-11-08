import { expect, test } from "bun:test";
import {
  CONFIG_EXPORT_FORMAT,
  CONFIG_EXPORT_VERSION,
  RICE_EXPORT_MAX_BYTES,
  THEME_MAX_BYTES,
  WIDGET_SOURCE_MAX_BYTES,
  WIDGETS_MAX,
} from "@shared";
import { validateConfigExport, validateRiceBundle } from "./config-import-validation";

const file = (path: string, content = "x") => ({ path, content });

function refused(value: unknown): string {
  const result = validateRiceBundle(value);
  if (result.ok) throw new Error("expected the bundle to be refused");
  return result.issues.join("\n");
}

function doc(rice?: unknown): unknown {
  return {
    format: CONFIG_EXPORT_FORMAT,
    version: CONFIG_EXPORT_VERSION,
    exportedAt: "2026-11-08T00:00:00.000Z",
    config: { services: [], shortcuts: [] },
    ...(rice === undefined ? {} : { rice }),
  };
}

test("a valid bundle passes, in the same order, with every allowed path form", () => {
  const files = [
    file("theme.css", "body{}"),
    file("widgets/a-1/tile.tsx"),
    file("widgets/a-1/widget.json", "{}"),
  ];
  const result = validateRiceBundle({ files });
  expect(result).toEqual({ ok: true, rice: { files } });
  expect(validateRiceBundle({ files: [] })).toEqual({ ok: true, rice: { files: [] } });
});

test("a path that is not exactly one of the 3 forms refuses the bundle", () => {
  for (const path of [
    "../theme.css",
    "widgets/../theme.css",
    "widgets/a/../../theme.css",
    "/etc/passwd",
    "/Users/me/.zshrc",
    "AGENTS.md",
    "CLAUDE.md",
    "widgets/portyx.d.ts",
    "widgets/a/extra.ts",
    "widgets/a/nested/tile.tsx",
    "widgets/A/tile.tsx",
    "widgets/-a/tile.tsx",
    `widgets/${"a".repeat(41)}/tile.tsx`,
    "config.json",
    "theme.css ",
    "widgets\\a\\tile.tsx",
    "",
  ]) {
    expect(refused({ files: [file("theme.css"), file(path)] })).toContain("is not allowed");
  }
});

test("a file entry that is not { path, content } text refuses the bundle", () => {
  expect(refused({ files: ["theme.css"] })).toContain("rice.files[0] must be an object");
  expect(refused({ files: [{ path: "theme.css" }] })).toContain("needs a text path");
  expect(refused({ files: [{ content: "x" }] })).toContain("needs a text path");
  expect(refused({ files: [{ path: 1, content: "x" }] })).toContain("needs a text path");
  expect(refused({ files: [{ path: "theme.css", content: 5 }] })).toContain("needs a text path");
  expect(refused({ files: [{ path: "theme.css", content: "x", mode: 0o777 }] })).toContain(
    "unknown key",
  );
});

test("the bundle shape is strict: an object with files and nothing else", () => {
  expect(refused(null)).toContain("rice must be an object");
  expect(refused([])).toContain("rice must be an object");
  expect(refused("x")).toContain("rice must be an object");
  expect(refused({})).toContain("rice.files must be an array");
  expect(refused({ files: {} })).toContain("rice.files must be an array");
  expect(refused({ files: [], extra: 1 })).toContain("unknown key");
});

test("a duplicate path refuses the bundle", () => {
  expect(refused({ files: [file("theme.css"), file("theme.css", "y")] })).toContain("duplicate");
  expect(
    refused({ files: [file("widgets/a/tile.tsx"), file("widgets/a/tile.tsx", "y")] }),
  ).toContain("duplicate");
});

test("a file over its per-file cap refuses the bundle, at the byte edge", () => {
  expect(validateRiceBundle({ files: [file("theme.css", "a".repeat(THEME_MAX_BYTES))] }).ok).toBe(
    true,
  );
  expect(refused({ files: [file("theme.css", "a".repeat(THEME_MAX_BYTES + 1))] })).toContain(
    "larger than",
  );
  expect(
    validateRiceBundle({ files: [file("widgets/a/tile.tsx", "a".repeat(WIDGET_SOURCE_MAX_BYTES))] })
      .ok,
  ).toBe(true);
  expect(
    refused({ files: [file("widgets/a/widget.json", "a".repeat(WIDGET_SOURCE_MAX_BYTES + 1))] }),
  ).toContain("larger than");
  // The cap counts UTF-8 bytes, not characters.
  const wide = "é".repeat(THEME_MAX_BYTES / 2 + 1);
  expect(wide.length).toBeLessThan(THEME_MAX_BYTES);
  expect(refused({ files: [file("theme.css", wide)] })).toContain("larger than");
});

test("the total over RICE_EXPORT_MAX_BYTES refuses the bundle", () => {
  const per = WIDGET_SOURCE_MAX_BYTES;
  const fits = RICE_EXPORT_MAX_BYTES / per;
  const files = Array.from({ length: fits }, (_, i) =>
    file(`widgets/w${String.fromCharCode(97 + i)}/tile.tsx`, "a".repeat(per)),
  );
  expect(validateRiceBundle({ files }).ok).toBe(true);
  files.push(file("widgets/zz/widget.json", "a"));
  expect(refused({ files })).toContain("in total");
});

test("more than WIDGETS_MAX widgets, or too many files, refuses the bundle", () => {
  const ids = Array.from({ length: WIDGETS_MAX + 1 }, (_, i) => `w${String.fromCharCode(97 + i)}`);
  expect(refused({ files: ids.map((id) => file(`widgets/${id}/tile.tsx`)) })).toContain(
    "more than",
  );
  const many = Array.from({ length: 200 }, () => file("theme.css"));
  expect(refused({ files: many })).toContain("more than");
});

test("content that is not well-formed UTF-8 text refuses the bundle", () => {
  expect(refused({ files: [file("theme.css", "ok \ud800 lone surrogate")] })).toContain("UTF-8");
  expect(validateRiceBundle({ files: [file("theme.css", "emoji \u{1F600} ok")] }).ok).toBe(true);
});

test("an issue never echoes a huge path", () => {
  const issues = refused({ files: [file(`widgets/${"a".repeat(5000)}/tile.tsx`)] });
  expect(issues.length).toBeLessThan(400);
});

test("every problem is listed at once", () => {
  const issues = refused({
    files: [file("a.txt"), file("../b"), file("theme.css"), file("theme.css")],
  });
  expect(issues.split("\n")).toHaveLength(3);
});

test("a config document without rice is accepted and carries no rice (old exports)", () => {
  const result = validateConfigExport(doc());
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.rice).toBeUndefined();
});

test("a config document with a valid rice returns the bundle", () => {
  const files = [file("theme.css", "body{}")];
  const result = validateConfigExport(doc({ files }));
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.rice).toEqual({ files });
});

test("an invalid rice refuses the whole document", () => {
  for (const bad of [null, [], { files: [file("../x")] }, { files: "x" }]) {
    const result = validateConfigExport(doc(bad));
    expect(result.ok).toBe(false);
  }
});
