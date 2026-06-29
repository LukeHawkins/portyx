import type { HealthResponse } from "@shared";
import { Hono } from "hono";

/**
 * The daemon's Hono app. Exported separately from the server entry point so
 * tests can exercise routes via `app.request(...)` without binding a port.
 */
export const app = new Hono();

app.get("/api/health", (c) => {
  const body: HealthResponse = {
    status: "ok",
    service: "portyx-daemon",
    timestamp: new Date().toISOString(),
  };
  return c.json(body);
});
