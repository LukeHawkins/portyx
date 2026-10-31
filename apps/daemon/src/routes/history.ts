import type { ConfigStore, HistoryStore } from "@daemon/services";
import type { HistoryResponse } from "@shared";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { validateHistoryRecord } from "./history-validation";
import { errorResponse, jsonBody } from "./route-helpers";

/** POST bodies are one kind + one value: 16 KB is far above any valid record. */
const MAX_BODY_BYTES = 16 * 1024;

/**
 * `/api/history`: portyx's own search history (never browser data). GET lists it
 * (shortcut entries whose shortcut is gone are left out), POST records one use,
 * DELETE clears it. Input is validated at the edge; values are never logged.
 */
export function historyRoutes(store: ConfigStore, history: HistoryStore): Hono {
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
    .delete("/", async (c) => {
      await history.clear();
      return c.body(null, 204);
    });
}
