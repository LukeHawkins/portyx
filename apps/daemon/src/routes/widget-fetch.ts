import type { WidgetLookup } from "@daemon/services/widget-lookup";
import { Hono } from "hono";

/** `GET /api/widgets/:id/fetch?url=`: the outside-data proxy for widgets. Stub; filled by its builder. */
export function widgetFetchRoutes(_lookup: WidgetLookup) {
  return new Hono();
}
