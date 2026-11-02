import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { isHexColor } from "./color";

test("isHexColor accepts the four hex forms and rejects everything else", () => {
  for (const ok of ["#fff", "#ffff", "#1c3560", "#1c356080"]) expect(isHexColor(ok)).toBe(true);
  for (const bad of ["fff", "#ff", "#fffff", "red", "url(x)", "rgb(1,2,3)", 5, null]) {
    expect(isHexColor(bad)).toBe(false);
  }
});

test("theme hook and backgrounds use the shared helper, not their own pattern", () => {
  for (const file of ["../hooks/use-apply-theme.ts", "./backgrounds.ts"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    expect(src).toContain('@web/lib/color"');
    expect(src).not.toMatch(/\[0-9a-f\]\{3,4\}/);
  }
});
