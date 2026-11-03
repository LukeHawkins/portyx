import type { WeatherService } from "@daemon/services";
import type { WeatherState } from "@shared";
import { Hono } from "hono";

/**
 * `GET /api/weather` — the current weather snapshot (current conditions + 7-day
 * forecast). State is fetched and cached by `WeatherService` and pushed over SSE
 * when refreshed; this route serves the cached snapshot for an initial page load.
 * Returns `{ weather: null }` before the first successful fetch, and
 * `{ weather: null, status: "no_location" }` while no location label is set.
 */
export function weatherRoutes(service: WeatherService): Hono {
  return new Hono().get("/", (c) => c.json(service.state satisfies WeatherState));
}
