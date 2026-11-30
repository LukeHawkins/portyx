import { expect, test } from "bun:test";
import type { LocationSearchResponse } from "@shared";
import { locationRoutes } from "./location";

const results = [{ label: "Lisbon, Portugal", lat: 38.73, lon: -9.15, country: "Portugal" }];

test("GET /search returns results for a trimmed query", async () => {
  const seen: string[] = [];
  const app = locationRoutes(async (q) => {
    seen.push(q);
    return results;
  });
  const res = await app.request("/search?q=%20Lisbon%20");
  expect(res.status).toBe(200);
  expect(((await res.json()) as LocationSearchResponse).results).toEqual(results);
  expect(seen).toEqual(["Lisbon"]);
});

test("GET /search rejects a missing, short or long q with 400", async () => {
  const app = locationRoutes(async () => results);
  expect((await app.request("/search")).status).toBe(400);
  expect((await app.request("/search?q=a")).status).toBe(400);
  expect((await app.request("/search?q=%20%20a%20%20")).status).toBe(400);
  expect((await app.request(`/search?q=${"x".repeat(101)}`)).status).toBe(400);
});

test("GET /search answers 502 when the geocoder fails", async () => {
  const app = locationRoutes(async () => {
    throw new Error("down");
  });
  expect((await app.request("/search?q=Lisbon")).status).toBe(502);
});

test("a failed search logs one line with the error and never the search text", async () => {
  const lines: string[] = [];
  const realWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    lines.push(args.join(" "));
  };
  try {
    const app = locationRoutes(async (q) => {
      throw new TypeError(`fetch failed for ?name=${q}`);
    });
    const res = await app.request("/search?q=Secretville");
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      error: "place search is unavailable",
      code: "upstream_failed",
    });
  } finally {
    console.warn = realWarn;
  }
  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain("TypeError");
  expect(lines[0]).toContain("fetch failed");
  expect(lines[0]).not.toContain("Secretville");
});
