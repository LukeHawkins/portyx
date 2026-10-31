import type { ConfigStore, HistoryStore } from "@daemon/services";
import type { HistoryResponse } from "@shared";
import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { validateHistoryRecord } from "./history-validation";
import { errorResponse, jsonBody } from "./route-helpers";

/** POST bodies are one kind + one value: 16 KB is far above any valid record. */
const MAX_BODY_BYTES = 16 * 1024;

/**
 * Cross-origin guard for the mutating routes. CORS alone only hides the response:
 * the daemon would still run a cross-origin request. This rejects (403) any request
 * whose `Origin` is neither the daemon's own host nor the dev web origin. A request
 * with no `Origin` (curl, same-origin GET-like fetches) passes.
 */
function sameOriginGuard(devOrigin: string): MiddlewareHandler {
  return async (c, next) => {
    const origin = c.req.header("origin");
    if (origin !== undefined && origin !== devOrigin) {
      let host: string | undefined;
      try {
        host = new URL(origin).host;
      } catch {
        host = undefined;
      }
      if (host === undefined || host !== c.req.header("host")) {
        return c.json({ error: "cross-origin request refused", code: "forbidden_origin" }, 403);
      }
    }
    await next();
  };
}

/**
 * `/api/history`: portyx's own search history (never browser data). GET lists it
 * (shortcut entries whose shortcut is gone are left out), POST records one use,
 * DELETE clears it. Input is validated at the edge; values are never logged.
 */
export function historyRoutes(store: ConfigStore, history: HistoryStore, devOrigin: string): Hono {
  const guard = sameOriginGuard(devOrigin);
  return new Hono()
    .get("/", async (c) => {
      const config = await store.read();
      if (!config.settings.searchHistory) return c.json({ entries: [] } satisfies HistoryResponse);
      const ids = new Set(config.shortcuts.map((s) => s.id));
      const entries = (await history.read()).filter(
        (e) => e.kind !== "shortcut" || ids.has(e.value),
      );
      return c.json({ entries } satisfies HistoryResponse);
    })
    .post(
      "/",
      guard,
      bodyLimit({
        maxSize: MAX_BODY_BYTES,
        onError: (c) => c.json({ error: "request body too large", code: "validation_failed" }, 400),
      }),
      async (c) => {
        try {
          const config = await store.read();
          if (!config.settings.searchHistory) {
            return c.json({ error: "search history is turned off", code: "history_disabled" }, 409);
          }
          const ids = new Set(config.shortcuts.map((s) => s.id));
          const record = validateHistoryRecord(await jsonBody(c), ids);
          await history.record(record.kind, record.value, Date.now());
          return c.body(null, 204);
        } catch (err) {
          return errorResponse(c, err);
        }
      },
    )
    .delete("/", guard, async (c) => {
      await history.clear();
      return c.body(null, 204);
    });
}
