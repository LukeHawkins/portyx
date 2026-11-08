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
  // The box for added widgets is wide-window only, and its selector is as weak as `.bento-right`.
  const outside = css.replace(media("@media (width > 68.75rem)"), "");
  expect(outside).not.toMatch(/\.bento-right:where\(\[data-widgets\]\)/);
  expect(media("@media (width > 68.75rem)")).toMatch(/\.bento-right:where\(\[data-widgets\]\)/);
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

test("a column with added widgets is a flex column: the TILE sizes itself, not its position", () => {
  const wide = media("@media (width > 68.75rem)");
  // All three columns become one flex column that scrolls.
  expect(wide).toMatch(
    /\.bento-left:where\(\[data-widgets\]\),\s*\.bento-centre:where\(\[data-widgets\]\),\s*\.bento-right:where\(\[data-widgets\]\) \{[^}]*display: flex;[^}]*flex-direction: column;[^}]*overflow-y: auto;/,
  );
  // No row template in these columns: a row is a position, and `order` moved tiles between rows.
  const columnRules = [...wide.matchAll(/[^{}]*\[data-widgets\][^{}]*\{[^}]*\}/g)].map((m) => m[0]);
  expect(columnRules.length).toBeGreaterThan(4);
  for (const r of columnRules) expect(r).not.toMatch(/grid-template-rows|grid-auto-rows/);
  // The built-in tiles that fill a column take the spare height and keep a minimum height.
  expect(wide).toMatch(
    /\.bento-left\[data-widgets\] > :is\(\.tile-todo, \.tile-services\)\),[^{]*\{\s*flex: 1 1 0;\s*min-height: 9rem;/,
  );
  expect(wide).toMatch(
    /\.bento-right\[data-widgets\] > \.tile-shortcuts\) \{\s*flex: 1 1 0;\s*min-height: 14rem;/,
  );
  expect(wide).toMatch(
    /\.bento-centre\[data-widgets\] > \.tile-clock\) \{\s*flex: 1 1 0;\s*min-height: min-content;/,
  );
  expect(wide).toMatch(/\.tile-clock\[data-widget-replaces\]\) \{\s*min-height: 14rem;/);
  // Every other tile (Quick Launch, the Weather row, an added widget) keeps its content height.
  expect(wide).toMatch(/\.tile-pinned, \.bento-centre-top\)\) \{\s*flex: none;/);
  expect(wide).toMatch(
    /:where\(\.tile-widget\[data-widget-slot\]\) \{\s*max-height: min\(24rem, 35dvh\);\s*flex: none;/,
  );
  // `.tile-widget` has no specificity, so a replacing widget keeps the minimum height of its tile.
  expect(css).toMatch(/:where\(\.tile-widget\) \{\s*min-height: 0;/);
  // With no widgets the columns keep their grid rows (no `data-widgets` attribute, no change).
  expect(rule(".bento-left")).toMatch(/grid-template-rows: minmax\(0, 1fr\) minmax\(0, 1fr\)/);
  expect(rule(".bento-centre")).toMatch(/grid-template-rows: auto minmax\(0, 1fr\) auto/);
});

test("the last-resort short window gives the filling tiles of a widget column their content height", () => {
  const short = media("@media (max-height: 31.25rem)");
  expect(short).toMatch(
    /\[data-widgets\][^{]*:is\(\.tile-todo, \.tile-services, \.tile-clock, \.tile-shortcuts\) \{\s*flex: none;/,
  );
});

test("the column rules for added widgets live only on a wide window, so tablet and phone keep display: contents", () => {
  // Outside the wide block a `data-widgets` column rule would beat the flattening rules.
  const outside = css.replace(media("@media (width > 68.75rem)"), "");
  expect(outside).not.toMatch(/\.bento-(left|centre|right):where\(\[data-widgets\]\)/);
  expect(media("@media (50.0625rem <= width <= 68.75rem)")).toMatch(/\.bento-left,/);
  expect(media("@media (max-width: 50rem)")).toMatch(/\.bento-left,/);
});
