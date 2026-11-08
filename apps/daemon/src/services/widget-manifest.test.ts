import { expect, test } from "bun:test";
import { REPLACEABLE_TILES, WIDGET_SLOTS, type WidgetManifest } from "@shared";
import { ManifestError, validateManifest } from "./widget-manifest";

function refused(raw: unknown): string {
  try {
    validateManifest(raw);
  } catch (err) {
    expect(err).toBeInstanceOf(ManifestError);
    return (err as Error).message;
  }
  throw new Error("expected the manifest to be refused");
}

test("a title alone is a valid manifest", () => {
  expect(validateManifest({ title: "Crypto" })).toEqual({ title: "Crypto" });
});

test("every field is kept when valid", () => {
  const manifest: WidgetManifest = {
    title: "Prices",
    icon: "si:bitcoin",
    slot: "left",
    replaces: "weather",
    hosts: ["api.coingecko.com", "a-b.example.co.uk"],
  };
  expect(validateManifest(manifest)).toEqual(manifest);
});

test("the manifest must be a JSON object", () => {
  for (const raw of [null, [], "x", 3, true]) {
    expect(refused(raw)).toContain("must be a JSON object");
  }
});

test("an unknown key is refused by name", () => {
  expect(refused({ title: "A", tittle: "typo" })).toContain('unknown key "tittle"');
  expect(refused({ title: "A", host: ["x.com"] })).toContain('unknown key "host"');
});

test("the title is 1 to 40 characters", () => {
  expect(refused({})).toContain("title must be 1 to 40");
  expect(refused({ title: "" })).toContain("title must be 1 to 40");
  expect(refused({ title: "   " })).toContain("title must be 1 to 40");
  expect(refused({ title: 5 })).toContain("title must be 1 to 40");
  expect(refused({ title: "x".repeat(41) })).toContain("title must be 1 to 40");
  expect(validateManifest({ title: "x".repeat(40) }).title).toHaveLength(40);
});

test("the icon is a lucide: or si: name", () => {
  expect(validateManifest({ title: "A", icon: "lucide:CloudSun" }).icon).toBe("lucide:CloudSun");
  for (const icon of ["Cloud", "emoji:x", "lucide:", "lucide:a b", "si:../x", 3]) {
    expect(refused({ title: "A", icon })).toContain("icon must look like");
  }
});

test("the slot and replaces values come from the contract lists", () => {
  for (const slot of WIDGET_SLOTS) expect(validateManifest({ title: "A", slot }).slot).toBe(slot);
  for (const replaces of REPLACEABLE_TILES) {
    expect(validateManifest({ title: "A", replaces }).replaces).toBe(replaces);
  }
  expect(refused({ title: "A", slot: "top" })).toContain("slot must be one of");
  expect(refused({ title: "A", replaces: "calendar" })).toContain("replaces must be one of");
  expect(refused({ title: "A", replaces: 1 })).toContain("replaces must be one of");
});

test("hosts must be exact public host names", () => {
  expect(refused({ title: "A", hosts: "api.example.com" })).toContain("hosts must be a list");
  const bad = [
    "*.example.com",
    "example.com:8080",
    "127.0.0.1",
    "10.0.0.1",
    "localhost",
    "API.example.com",
    "example.com/path",
    "https://example.com",
    "[::1]",
    "",
    5,
    "exa mple.com",
    "-a.example.com",
  ];
  for (const host of bad) {
    expect(refused({ title: "A", hosts: ["ok.example.com", host] })).toContain("hosts must hold");
  }
  expect(validateManifest({ title: "A", hosts: [] }).hosts).toEqual([]);
});
