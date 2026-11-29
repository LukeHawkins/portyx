import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// docs/customise.md promises these class names to user themes (theme.css). A theme an AI
// wrote against them must keep working, so a rename here is a breaking change.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the documented theme hooks exist in the markup", () => {
  const dashboard = read("./components/dashboard.tsx");
  const search = read("./components/search-bar.tsx");
  const clock = read("./components/tiles/clock-tile.tsx");
  expect(search).toMatch(/<form[^>]*className="search-bar"/);
  expect(dashboard).toMatch(/className="controls-strip\b/);
  expect(dashboard).toMatch(/"tile-clock\b/);
  expect(clock).toMatch(/\bclock-time\b/);
});

test("the bento root carries the look as data-look, a theme hook", () => {
  const dashboard = read("./components/dashboard.tsx");
  expect(dashboard).toMatch(/className="bento relative"[\s\S]{0,40}data-look=\{look\}/);
  const css = read("./index.css");
  for (const look of ["calm", "balanced", "full", "custom"]) {
    expect(read("../../../packages/shared/src/looks.ts") + css).toContain(look);
  }
  expect(css).toMatch(/\.bento\[data-look="calm"\]/);
});

test("the search bar wrapper keeps its hooks: .search-bar-wrap around .search-bar", () => {
  expect(read("./components/search-bar.tsx")).toMatch(
    /className="search-bar-wrap relative"[\s\S]{0,80}className="search-bar"/,
  );
});
