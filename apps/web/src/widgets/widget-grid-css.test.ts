import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const css = readFileSync(join(import.meta.dir, "../index.css"), "utf8");

/** The text of the first rule whose selector line matches, from its `{` to its `}`. */
function rule(selector: string, from = 0): string {
  const at = css.indexOf(`${selector} {`, from);
  if (at < 0) throw new Error(`missing rule ${selector}`);
  return css.slice(at, css.indexOf("}", at));
}

/** The text of a media block, from its `@media` line to the line `}` that closes it. */
function media(query: string): string {
  const at = css.indexOf(query);
  if (at < 0) throw new Error(`missing ${query}`);
  return css.slice(at, css.indexOf("\n}\n", at));
}

test("on a wide window .bento-right is display: contents until a widget joins the column", () => {
  expect(rule(".bento-right")).toMatch(/display: contents/);
  expect(rule(".bento-right[data-widgets]")).toMatch(/display: grid/);
  expect(rule(".bento-right[data-widgets]")).toMatch(/grid-template-rows: minmax\(0, 1fr\)/);
});

test("on a wide window an added widget has a height cap and a replacing widget has none", () => {
  const wide = media("@media (width > 68.75rem)");
  expect(wide).toMatch(/\.tile-widget\[data-widget-slot\]/);
  expect(wide).toMatch(/max-height: min\(24rem, 35dvh\)/);
});

for (const [name, query] of [
  ["tablet", "@media (50.0625rem <= width <= 68.75rem)"],
  ["phone", "@media (max-width: 50rem)"],
] as const) {
  test(`the ${name} layout flattens .bento-right and puts added widgets after the built-in tiles`, () => {
    const block = media(query);
    expect(block).toMatch(/\.bento-right\[data-widgets\]/);
    expect(block).toMatch(/\.bento-right,/);
    expect(block).toMatch(/\.tile-widget\[data-widget-slot\] \{ order: 8; \}/);
  });
}
