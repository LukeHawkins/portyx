import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { IconCatalog } from "./icon-catalog";
import { SI_SVG_LOADERS } from "./si-icon-loaders.gen";

const siIconsDir = join(
  dirname(dirname(Bun.resolveSync("simple-icons/icons.json", import.meta.dir))),
  "icons",
);

test("the generated per-slug loaders cover every installed Simple Icons slug", () => {
  const slugs = readdirSync(siIconsDir)
    .filter((f) => f.endsWith(".svg"))
    .map((f) => f.slice(0, -4))
    .sort();
  // Fails after a simple-icons bump: run `bun apps/daemon/src/services/gen-si-loaders.ts`.
  expect(Object.keys(SI_SVG_LOADERS).sort()).toEqual(slugs);
});

test("a brand icon resolves from one per-slug file with its colour", async () => {
  const icon = await new IconCatalog().resolve("si", "github");
  expect(icon?.svg).toMatch(/^<svg fill="#[0-9A-Fa-f]{6}"/);
  expect(icon?.svg).not.toContain("<title>");
});

test("prototype and unknown names are plain misses", async () => {
  const catalog = new IconCatalog();
  expect(await catalog.resolve("si", "constructor")).toBeNull();
  expect(await catalog.resolve("si", "__proto__")).toBeNull();
  expect(await catalog.resolve("si", "no-such-brand")).toBeNull();
});

test("the first si: icon does not load the 5 MB simple-icons barrel", async () => {
  const script = `
    const { IconCatalog } = await import(${JSON.stringify(join(import.meta.dir, "icon-catalog"))});
    const c = new IconCatalog();
    await c.resolve("lucide", "Home"); // warm the runtime first
    const before = process.memoryUsage.rss();
    await c.resolve("si", "github");
    console.log((process.memoryUsage.rss() - before) / 1e6);
  `;
  const proc = Bun.spawnSync(["bun", "-e", script]);
  const delta = Number(proc.stdout.toString().trim());
  // The barrel costs about +34 MB; one slug costs a few MB.
  expect(delta).toBeLessThan(15);
});
