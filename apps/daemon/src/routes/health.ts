import type { HealthResponse } from "@shared";
import { Hono } from "hono";

/** `GET /api/health` — a cheap liveness probe used by the SPA and ops checks. */
export function healthRoutes(): Hono {
  return new Hono().get("/", (c) => {
    const body: HealthResponse = {
      status: "ok",
      service: "portyx-daemon",
      timestamp: new Date().toISOString(),
    };
    return c.json(body);
  });
}
