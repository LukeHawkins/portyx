import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const css = readFileSync(join(import.meta.dir, "index.css"), "utf8");

function block(re: RegExp): string {
  const m = css.match(re);
  if (!m) throw new Error(`missing ${re}`);
  return m[0];
}

test("tile entrance keyframes start above opacity 0 so FCP and LCP count the content", () => {
  for (const name of ["tile-enter", "tile-enter-fade"]) {
    const kf = block(new RegExp(`@keyframes ${name} \\{[^}]*\\}[^}]*\\}`));
    const from = kf.match(/from \{ opacity: ([\d.]+)/);
    expect(from).toBeTruthy();
    expect(Number(from?.[1])).toBeGreaterThan(0);
  }
});

test("the reduced-motion rule still disables the tile entrance", () => {
  expect(css).toMatch(
    /prefers-reduced-motion: reduce\) \{\s*\.tile-reveal,[\s\S]*?animation: none;/,
  );
});

/** Relative luminance of an oklch colour (L, C, h in degrees) via linear sRGB. */
function luminance(L: number, C: number, hDeg: number): number {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  return 0.2126 * clamp(r) + 0.7152 * clamp(g) + 0.0722 * clamp(bl);
}

test("light-theme error text has 4.5:1 contrast on the muted light grey", () => {
  const light = block(/\n\.light \{[\s\S]*?\n\}/);
  const d = light.match(/--destructive: oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/);
  expect(d).toBeTruthy();
  const red = luminance(Number(d?.[1]), Number(d?.[2]), Number(d?.[3]));
  const grey = luminance(0.9, 0.01, 265); // --muted in the light theme, the darkest surface
  expect((grey + 0.05) / (red + 0.05)).toBeGreaterThanOrEqual(4.5);
});
