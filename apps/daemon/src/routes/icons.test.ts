import { describe, expect, test } from "bun:test";
import { ICON_CATALOG_VERSION, type IconSearchResponse, iconSvgUrl } from "@shared";
import { Hono } from "hono";
import { IconCatalog, INSTALLED_ICON_VERSION } from "@daemon/services/icon-catalog";
import { iconRoutes } from "./icons";

const V = `/api/icons/v/${ICON_CATALOG_VERSION}`;
const app = new Hono().route("/api/icons", iconRoutes(new IconCatalog()));

describe("GET /api/icons/<set>/<name>.svg", () => {
  test("resolves a lucide name (PascalCase) with hardened headers", async () => {
    const res = await app.request(`${V}/lucide/SkipForward.svg`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    );
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("etag")).toBeTruthy();
    const svg = await res.text();
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('stroke="currentColor"');
  });

  test("resolves a brand icon carrying its colour", async () => {
    const res = await app.request(`${V}/si/github.svg`);
    expect(res.status).toBe(200);
    const svg = await res.text();
    expect(svg).toMatch(/^<svg fill="#[0-9A-Fa-f]{6}"/);
  });

  test("answers a matching If-None-Match with 304", async () => {
    const first = await app.request(`${V}/si/github.svg`);
    const etag = first.headers.get("etag") ?? "";
    const res = await app.request(`${V}/si/github.svg`, {
      headers: { "if-none-match": etag },
    });
    expect(res.status).toBe(304);
  });

  test("the shared catalog version matches the installed packages (bump both together)", () => {
    expect(ICON_CATALOG_VERSION).toBe(INSTALLED_ICON_VERSION);
    expect(iconSvgUrl("si", "github")).toBe(`${V}/si/github.svg`);
  });

  test("a stale version in the URL still serves the icon but is not immutable", async () => {
    const res = await app.request("/api/icons/v/old/si/github.svg");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).not.toContain("immutable");
    const bare = await app.request("/api/icons/si/github.svg");
    expect(bare.status).toBe(200);
    expect(bare.headers.get("cache-control")).not.toContain("immutable");
  });

  test.each([
    "/api/icons/v/l1.66.0-s16.24.1/lucide/NoSuchIconAnywhere.svg",
    "/api/icons/v/l1.66.0-s16.24.1/si/no-such-brand.svg",
    "/api/icons/v/l1.66.0-s16.24.1/lucide/constructor.svg",
    "/api/icons/v/l1.66.0-s16.24.1/lucide/__proto__.svg",
    "/api/icons/v/l1.66.0-s16.24.1/si/constructor.svg",
    "/api/icons/v/l1.66.0-s16.24.1/si/__proto__.svg",
    "/api/icons/v/l1.66.0-s16.24.1/si/toString.svg",
    "/api/icons/v/l1.66.0-s16.24.1/si/..%2Fpackage.svg",
    "/api/icons/v/l1.66.0-s16.24.1/other/github.svg",
    "/api/icons/v/l1.66.0-s16.24.1/si/github",
  ])("returns 404 for %s", async (path) => {
    const res = await app.request(path);
    expect(res.status).toBe(404);
  });
});

describe("GET /api/icons/search", () => {
  test("returns brand matches with a hex colour", async () => {
    const res = await app.request("/api/icons/search?set=si&q=github&limit=5");
    expect(res.status).toBe(200);
    const body = (await res.json()) as IconSearchResponse;
    expect(body.set).toBe("si");
    expect(body.results.length).toBeGreaterThan(0);
    expect(body.results.length).toBeLessThanOrEqual(5);
    expect(body.results[0]?.name).toBe("github");
    expect(body.results[0]?.hex).toMatch(/^[0-9A-Fa-f]{6}$/);
  });

  test("returns lucide matches in PascalCase, ignoring hyphens in the query", async () => {
    const body = (await (
      await app.request("/api/icons/search?set=lucide&q=skip-forward")
    ).json()) as IconSearchResponse;
    expect(body.results.map((r) => r.name)).toContain("SkipForward");
  });

  test("an empty query pages the catalog and limit is clamped", async () => {
    const body = (await (
      await app.request("/api/icons/search?set=lucide&limit=100000")
    ).json()) as IconSearchResponse;
    expect(body.results.length).toBe(200);
    expect(body.total).toBeGreaterThan(1000);
  });

  test("rejects an unknown set", async () => {
    expect((await app.request("/api/icons/search?set=constructor&q=a")).status).toBe(400);
  });
});
