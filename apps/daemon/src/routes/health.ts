import type { HealthResponse, HealthWarning } from "@shared";
import { Hono } from "hono";

/** Where the warnings come from (the config store); may need to load the config first. */
export type WarningSource = () => HealthWarning[] | Promise<HealthWarning[]>;

/**
 * `GET /api/health`: a cheap liveness probe used by the SPA and ops checks. `warnings` lists
 * the problems with the data folder the user must see (empty when all is well).
 */
export function healthRoutes(source: WarningSource): Hono {
  return new Hono().get("/", async (c) => {
    let warnings: HealthWarning[] = [];
    try {
      warnings = (await source()) ?? [];
    } catch {
      // A failing source must not fail a liveness probe.
    }
    const body: HealthResponse = {
      status: "ok",
      service: "portyx-daemon",
      timestamp: new Date().toISOString(),
      warnings,
    };
    return c.json(body);
  });
}
