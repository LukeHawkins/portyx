import { configRoutes, eventRoutes, healthRoutes } from "@daemon/routes";
import { ConfigStore, EventBus } from "@daemon/services";
import { Hono } from "hono";

/**
 * Build the daemon's Hono app from its dependencies. Taking the store and bus as
 * arguments keeps it testable — tests point the store at a throwaway directory
 * without touching the real config.
 */
export function createApp(store: ConfigStore, bus: EventBus): Hono {
  const app = new Hono();

  app.route("/api/health", healthRoutes());
  app.route("/api/config", configRoutes(store, bus));
  app.route("/api/events", eventRoutes(store, bus));

  return app;
}

/** Shared singletons for the running daemon. */
export const store = new ConfigStore();
export const bus = new EventBus();

/**
 * The daemon's app. Exported so the server entry binds it and tests exercise
 * routes via `app.request(...)` without binding a port.
 */
export const app = createApp(store, bus);
