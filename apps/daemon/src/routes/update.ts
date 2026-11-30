import type { UpdateCheck } from "@daemon/services";
import type { UpdateState } from "@shared";
import { Hono } from "hono";

/**
 * `GET /api/update`: the running version and the newest release the daily check found.
 * It answers from memory and never starts a request to GitHub.
 */
export function updateRoutes(service: UpdateCheck): Hono {
  return new Hono().get("/", (c) => c.json(service.state satisfies UpdateState));
}
