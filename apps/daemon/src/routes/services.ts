import {
  validatePort,
  validateServiceCreate,
  validateServiceRename,
} from "@daemon/routes/service-validation";
import type { ConfigStore, EventBus, ServiceMonitor } from "@daemon/services";
import type { ServicesResponse } from "@shared";
import type { Context } from "hono";
import { Hono } from "hono";
import { ValidationError } from "./config-validation";

/** Thrown when a request body isn't parseable JSON (distinct code from validation). */
class BadRequestError extends Error {}

async function jsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new BadRequestError();
  }
}

/** Map a thrown request error to the standard `{ error, code }` 400, else rethrow. */
function errorResponse(c: Context, err: unknown): Response {
  if (err instanceof BadRequestError) {
    return c.json({ error: "request body must be valid JSON", code: "bad_request" }, 400);
  }
  if (err instanceof ValidationError) {
    return c.json({ error: err.message, code: "validation_failed" }, 400);
  }
  throw err;
}

/**
 * `/api/services` — the live status snapshot (GET) plus pin CRUD. Pins persist to
 * the config store; every mutation re-broadcasts the config and triggers an
 * immediate monitor refresh, which pushes a fresh `services` snapshot over SSE so
 * all tabs converge. Input is validated at this edge.
 */
export function serviceRoutes(store: ConfigStore, bus: EventBus, monitor: ServiceMonitor): Hono {
  /** Persist-driven mutation epilogue: broadcast config, rescan, return snapshot. */
  async function broadcastAndSnapshot(c: Context, status: 200 | 201): Promise<Response> {
    const services = await monitor.refresh();
    return c.json({ services } satisfies ServicesResponse, status);
  }

  return new Hono()
    .get("/", (c) => c.json({ services: monitor.services } satisfies ServicesResponse))
    .post("/", async (c) => {
      try {
        const input = validateServiceCreate(await jsonBody(c));
        const config = await store.upsertService(input);
        bus.publish({ type: "config", data: config });
        return await broadcastAndSnapshot(c, 201);
      } catch (err) {
        return errorResponse(c, err);
      }
    })
    .patch("/:port", async (c) => {
      try {
        const port = validatePort(c.req.param("port"));
        const name = validateServiceRename(await jsonBody(c));
        const config = await store.renameService(port, name);
        if (!config) {
          return c.json({ error: "no pinned service on that port", code: "not_found" }, 404);
        }
        bus.publish({ type: "config", data: config });
        return await broadcastAndSnapshot(c, 200);
      } catch (err) {
        return errorResponse(c, err);
      }
    })
    .delete("/:port", async (c) => {
      try {
        const port = validatePort(c.req.param("port"));
        const config = await store.removeService(port);
        bus.publish({ type: "config", data: config });
        return await broadcastAndSnapshot(c, 200);
      } catch (err) {
        return errorResponse(c, err);
      }
    });
}
