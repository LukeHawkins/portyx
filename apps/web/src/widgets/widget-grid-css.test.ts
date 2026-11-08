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
  expect(wide).toMatch(/:where\(\.tile-widget\[data-widget-slot\]\)/);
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
    expect(block).toMatch(/:where\(\.tile-widget\[data-widget-slot\]\) \{ order: 8; \}/);
  });
}

test("every slot rule is inside :where(), so a plain .tile-widget-<id> rule in theme.css wins", () => {
  // `.tile-widget[data-widget-slot]` is (0,2,0); `.tile-widget-<id>` is (0,1,0) and lost to it.
  const bare = [...css.matchAll(/(.{0,7})\.tile-widget\[data-widget-slot\]/g)].filter(
    (m) => m[1] !== ":where(",
  );
  expect(bare).toHaveLength(0);
  const wrapped = [...css.matchAll(/:where\(\.tile-widget\[data-widget-slot\]\)/g)];
  // The max-height on a wide window, and the order on tablet and phone.
  expect(wrapped).toHaveLength(3);
});

test("a column with added widgets keeps its built-in rows, sizes widget rows to content and scrolls", () => {
  const wide = media("@media (width > 68.75rem)");
  expect(wide).toMatch(
    /\.bento-left\[data-widgets\],\s*\.bento-centre\[data-widgets\] \{[^}]*grid-auto-rows: max-content;[^}]*overflow-y: auto;/,
  );
  expect(wide).toMatch(
    /\.bento-left\[data-widgets\] \{\s*grid-template-rows: repeat\(2, minmax\(9rem, 1fr\)\);/,
  );
  expect(wide).toMatch(
    /\.bento-centre\[data-widgets\] \{\s*grid-template-rows: auto minmax\(min-content, 1fr\) auto;/,
  );
  // With no widgets the columns keep their rows (no `data-widgets` attribute, no change).
  expect(rule(".bento-left")).toMatch(/grid-template-rows: minmax\(0, 1fr\) minmax\(0, 1fr\)/);
  expect(rule(".bento-centre")).toMatch(/grid-template-rows: auto minmax\(0, 1fr\) auto/);
});

test("the column rules for added widgets live only on a wide window, so tablet and phone keep display: contents", () => {
  // `.bento-left[data-widgets]` is (0,2,0): outside the wide block it would beat `.bento-left`.
  const outside = css.replace(media("@media (width > 68.75rem)"), "");
  expect(outside).not.toMatch(/\.bento-(left|centre)\[data-widgets\] \{/);
  expect(media("@media (50.0625rem <= width <= 68.75rem)")).toMatch(/\.bento-left,/);
  expect(media("@media (max-width: 50rem)")).toMatch(/\.bento-left,/);
});
