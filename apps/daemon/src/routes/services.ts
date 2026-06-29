import {
  validatePort,
  validateServiceCreate,
  validateServiceRename,
} from "@daemon/routes/service-validation";
import type { ConfigStore, EventBus, ServiceMonitor } from "@daemon/services";
import type { ServicesResponse } from "@shared";
import type { Context } from "hono";
import { Hono } from "hono";
import { errorResponse, jsonBody } from "./route-helpers";

/**
 * `/api/services` — the live status snapshot (GET) plus pin CRUD. Pins persist to
 * the config store; every mutation re-broadcasts the config and triggers an
 * immediate monitor refresh, which pushes a fresh `services` snapshot over SSE so
 * all tabs converge. Input is validated at this edge.
 */
export function serviceRoutes(store: ConfigStore, bus: EventBus, monitor: ServiceMonitor): Hono {
  /** Rescan after a pin mutation (which pushes a fresh `services` event) and respond. */
  async function rescanAndRespond(c: Context, status: 200 | 201): Promise<Response> {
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
        return await rescanAndRespond(c, 201);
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
        return await rescanAndRespond(c, 200);
      } catch (err) {
        return errorResponse(c, err);
      }
    })
    .delete("/:port", async (c) => {
      try {
        const port = validatePort(c.req.param("port"));
        const config = await store.removeService(port);
        bus.publish({ type: "config", data: config });
        return await rescanAndRespond(c, 200);
      } catch (err) {
        return errorResponse(c, err);
      }
    });
}
