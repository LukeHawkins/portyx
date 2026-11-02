import { searchLocations } from "@daemon/services/weather-service";
import type { LocationSearchResponse, LocationSearchResult } from "@shared";
import { Hono } from "hono";

const MIN_QUERY = 2;
const MAX_QUERY = 100;

/**
 * `GET /api/location/search?q=` — place search for the location setting. `q` is trimmed and
 * must be 2 to 100 characters, else 400. The query text is never logged. `search` is
 * injectable so tests need no network.
 */
export function locationRoutes(
  search: (query: string) => Promise<LocationSearchResult[]> = searchLocations,
): Hono {
  return new Hono().get("/search", async (c) => {
    const q = (c.req.query("q") ?? "").trim();
    if (q.length < MIN_QUERY || q.length > MAX_QUERY) {
      return c.json(
        { error: `q must be ${MIN_QUERY} to ${MAX_QUERY} characters`, code: "validation_failed" },
        400,
      );
    }
    try {
      return c.json({ results: await search(q) } satisfies LocationSearchResponse);
    } catch {
      return c.json({ error: "place search is unavailable", code: "upstream_failed" }, 502);
    }
  });
}
