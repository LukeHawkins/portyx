import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../index.css", import.meta.url), "utf8");
const src = readFileSync(new URL("./dashboard.tsx", import.meta.url), "utf8");

test("reveal cascade is tight: 30 ms per tile and a 250 ms fade", () => {
  expect(css).toContain("animation: tile-enter 250ms cubic-bezier(0.22, 1, 0.36, 1) backwards;");
  expect(src).toContain("REVEAL_STEP_MS = 30");
});

test("reduced motion removes the reveal animation entirely", () => {
  const block = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
  expect(block).toMatch(/\.tile-reveal\.is-revealed,[\s\S]*?animation: none;/);
});

test("every tile sits inside an error boundary", () => {
  expect(src.match(/<TileBoundary\s/g)?.length).toBeGreaterThanOrEqual(7);
});

test("live tiles sit in data-live wrappers that the CSS dims while offline", () => {
  expect(src.match(/data-live=\{live\}/g)?.length).toBe(2);
  expect(css).toMatch(
    /\.live-wrap\[data-live="off"\] > \.tile-reveal\.is-revealed \{\s*opacity: 0\.\d+/,
  );
  expect(css).toMatch(/\.live-wrap \{\s*display: contents;/);
});

test("each tile boundary resets on its own data", () => {
  expect(src.match(/<TileBoundary\s[^>]*queryKey=\{/g)?.length).toBe(7);
  expect(src.match(/resetKey=\{data\}/g)?.length).toBe(1);
});
