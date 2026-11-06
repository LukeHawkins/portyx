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
