import type {
  ConfigStore,
  EventBus,
  NowPlayingMonitor,
  ServiceMonitor,
  ShortcutMonitor,
  WeatherService,
} from "@daemon/services";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";

/** Heartbeat interval (ms) to keep proxies from dropping an idle SSE stream. */
const HEARTBEAT_MS = 30_000;

/**
 * `GET /api/events` — the SSE channel. On connect it pushes the current config,
 * services, shortcuts, now-playing, and weather snapshots so a freshly-opened tab
 * converges immediately, then relays every bus event until the client disconnects.
 * A periodic `ping` keeps the connection alive.
 */
export function eventRoutes(
  store: ConfigStore,
  bus: EventBus,
  monitor: ServiceMonitor,
  shortcuts: ShortcutMonitor,
  nowPlaying: NowPlayingMonitor,
  weather: WeatherService,
): Hono {
  return new Hono().get("/", (c) =>
    streamSSE(c, async (stream) => {
      const config = await store.read();
      await stream.writeSSE({ event: "config", data: JSON.stringify(config) });
      await stream.writeSSE({
        event: "services",
        data: JSON.stringify({ services: monitor.services }),
      });
      await stream.writeSSE({
        event: "shortcuts",
        data: JSON.stringify({ shortcuts: shortcuts.shortcuts }),
      });
      await stream.writeSSE({
        event: "nowplaying",
        data: JSON.stringify(nowPlaying.state),
      });
      await stream.writeSSE({
        event: "weather",
        data: JSON.stringify(weather.state),
      });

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
