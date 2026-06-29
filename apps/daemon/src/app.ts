import { Hono } from "hono";

/**
 * The daemon's Hono app. Exported separately from the server entry point so
 * tests can exercise routes via `app.request(...)` without binding a port.
 */
export const app = new Hono();

app.get("/api/health", (c) =>
  c.json({
    status: "ok" as const,
    service: "portyx-daemon",
    timestamp: new Date().toISOString(),
  }),
);
