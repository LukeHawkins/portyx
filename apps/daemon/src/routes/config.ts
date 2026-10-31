import { ValidationError, validateSettingsPatch } from "@daemon/routes/config-validation";
import { rejectCrossOrigin } from "@daemon/routes/origin-guard";
import type { ConfigStore, EventBus } from "@daemon/services";
import { detectLocationByIp } from "@daemon/services";
import { Hono } from "hono";

/**
 * `/api/config` — read the whole config (GET) and patch settings (PATCH).
 * Input is validated at this edge; on success the new config is broadcast over
 * the event bus so every open tab converges.
 */
export function configRoutes(store: ConfigStore, bus: EventBus): Hono {
  return new Hono()
    .get("/", async (c) => c.json(await store.read()))
    .patch("/", async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ error: "request body must be valid JSON", code: "bad_request" }, 400);
      }

      // The wallpapers folder makes the daemon read an arbitrary directory, so a
      // cross-site page must not be able to set it.
      if (typeof body === "object" && body !== null && "wallpapersDir" in body) {
        const refused = rejectCrossOrigin(c);
        if (refused) return refused;
      }

      let patch: ReturnType<typeof validateSettingsPatch>;
      try {
        patch = validateSettingsPatch(body);
      } catch (err) {
        if (err instanceof ValidationError) {
          return c.json({ error: err.message, code: "validation_failed" }, 400);
        }
        throw err;
      }

      const config = await store.patchSettings(patch);
      bus.publish({ type: "config", data: config });
      return c.json(config);
    })
    .post("/detect-location", async (c) => {
      const location = await detectLocationByIp();
      if (!location) {
        return c.json({ error: "could not detect location from IP", code: "detect_failed" }, 503);
      }
      const config = await store.patchSettings({ location: { ...location, auto: true } });
      bus.publish({ type: "config", data: config });
      return c.json(config);
    });
}
