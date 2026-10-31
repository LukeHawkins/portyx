import { expect, test } from "bun:test";
import { DEFAULT_BACKGROUND, GRADIENT_PRESETS } from "@shared";
import { GRADIENT_CSS, GRADIENT_LABELS, SOLID_COLORS } from "@web/lib/backgrounds";

test("every gradient preset has CSS and a label", () => {
  for (const id of GRADIENT_PRESETS) {
    expect(GRADIENT_CSS[id]).toContain("gradient(");
    expect(GRADIENT_LABELS[id].length).toBeGreaterThan(0);
  }
});

test("the default preset is the original near-black gradient", () => {
  expect(GRADIENT_CSS[DEFAULT_BACKGROUND.gradient]).toContain("oklch(0.14 0.012 265)");
});

test("solid colours are distinct #rrggbb values", () => {
  const values = SOLID_COLORS.map((c) => c.value);
  expect(new Set(values).size).toBe(values.length);
  for (const v of values) expect(v).toMatch(/^#[0-9a-f]{6}$/);
});
