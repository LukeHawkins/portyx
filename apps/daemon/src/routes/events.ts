import type { ConfigStore, EventBus } from "@daemon/services";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";

/** Heartbeat interval (ms) to keep proxies from dropping an idle SSE stream. */
const HEARTBEAT_MS = 30_000;

/**
 * `GET /api/events` — the SSE channel. On connect it pushes the current config
 * so a freshly-opened tab converges immediately, then relays every bus event
 * until the client disconnects. A periodic `ping` keeps the connection alive.
 */
export function eventRoutes(store: ConfigStore, bus: EventBus): Hono {
  return new Hono().get("/", (c) =>
    streamSSE(c, async (stream) => {
      const config = await store.read();
      await stream.writeSSE({ event: "config", data: JSON.stringify(config) });

      const unsubscribe = bus.subscribe((event) => {
        // Fire-and-forget: a write failure means the client is gone; onAbort cleans up.
        void stream
          .writeSSE({ event: event.type, data: JSON.stringify(event.data) })
          .catch(() => {});
      });
      stream.onAbort(unsubscribe);

      while (!stream.aborted) {
        await stream.sleep(HEARTBEAT_MS);
        // The client may have disconnected during the sleep; don't write to a dead stream.
        if (stream.aborted) break;
        await stream.writeSSE({ event: "ping", data: "" });
      }
    }),
  );
}
