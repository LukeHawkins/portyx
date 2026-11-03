import { afterEach, expect, test } from "bun:test";
import { DEFAULT_BACKGROUND, GRADIENT_PRESETS } from "@shared";
import {
  GRADIENT_CSS,
  GRADIENT_LABELS,
  readCachedBackground,
  SOLID_COLORS,
  scrimVars,
} from "@web/lib/backgrounds";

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

test("non-default presets are visibly lighter than near-black", () => {
  for (const id of GRADIENT_PRESETS) {
    if (id === DEFAULT_BACKGROUND.gradient) continue;
    const base = GRADIENT_CSS[id].match(/oklch\(([\d.]+) [\d.]+ [\d.]+\)\s*$/);
    expect(Number(base?.[1])).toBeGreaterThanOrEqual(0.2);
  }
});

test("solid colours are not near-black, except Ink", () => {
  for (const { label, value } of SOLID_COLORS) {
    if (label === "Ink") continue;
    const max = Math.max(...[1, 3, 5].map((i) => Number.parseInt(value.slice(i, i + 2), 16)));
    expect(max).toBeGreaterThanOrEqual(0x3a);
  }
});

test("scrim: full strength in image mode only, overlayOpacity scales every mode", () => {
  expect(scrimVars("image", 1)["--scrim-alpha"]).toBe(1);
  expect(scrimVars("image", 1.5)["--scrim-alpha"]).toBe(1.5);
  for (const mode of ["gradient", "color"] as const) {
    const alpha = scrimVars(mode, 1)["--scrim-alpha"] as number;
    expect(alpha).toBeGreaterThan(0);
    expect(alpha).toBeLessThan(0.5);
    expect(scrimVars(mode, 2)["--scrim-alpha"]).toBe(alpha * 2);
    expect(scrimVars(mode, 0)["--scrim-alpha"]).toBe(0);
  }
});

afterEach(() => localStorage.removeItem("portyx.background"));

function cache(color: string) {
  localStorage.setItem(
    "portyx.background",
    JSON.stringify({ background: { mode: "color", gradient: "midnight", color }, wallpaper: null }),
  );
}

test("readCachedBackground accepts a hex colour", () => {
  cache("#1c3560");
  expect(readCachedBackground()?.background.color).toBe("#1c3560");
});

test("readCachedBackground rejects a non-hex cached colour", () => {
  for (const bad of [
    "url(https://evil.test/x)",
    "red",
    "#12",
    "#zzzzzz",
    "#fff; background:url(x)",
  ]) {
    cache(bad);
    expect(readCachedBackground()).toBeNull();
  }
});

test("readCachedBackground drops a cached lightGradient that is not a preset", () => {
  const put = (lightGradient: unknown) =>
    localStorage.setItem(
      "portyx.background",
      JSON.stringify({
        background: { mode: "gradient", gradient: "midnight", color: "#161b26", lightGradient },
        wallpaper: null,
      }),
    );
  for (const bad of ["nope", "url(x)", 5, ""]) {
    put(bad);
    expect(readCachedBackground()?.background.lightGradient).toBeNull();
  }
  put("mist");
  expect(readCachedBackground()?.background.lightGradient).toBe("mist");
});
