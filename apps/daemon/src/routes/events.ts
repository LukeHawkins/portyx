import type {
  ConfigStore,
  EventBus,
  NowPlayingMonitor,
  ServiceMonitor,
  ShortcutMonitor,
  ThemeService,
  TodoSync,
  WeatherService,
} from "@daemon/services";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { createSseWriter } from "./sse-writer";

/** Heartbeat interval (ms) to keep proxies from dropping an idle SSE stream. */
const HEARTBEAT_MS = 30_000;

/**
 * `GET /api/events` — the SSE channel. On connect it pushes the current config,
 * services, shortcuts, now-playing, to-dos, weather, and theme snapshots so a freshly-opened
 * tab converges immediately, then relays every bus event until the client disconnects.
 * A periodic `ping` keeps the connection alive.
 */
export function eventRoutes(
  store: ConfigStore,
  bus: EventBus,
  monitor: ServiceMonitor,
  shortcuts: ShortcutMonitor,
  nowPlaying: NowPlayingMonitor,
  weather: WeatherService,
  todos: TodoSync,
  theme: ThemeService,
): Hono {
  return new Hono().get("/", (c) =>
    streamSSE(c, async (stream) => {
      // All writes for this stream — the initial snapshots, every bus event, and
      // the heartbeat — go through one serialized queue, so concurrent publishes
      // can't interleave `writeSSE` calls and corrupt the SSE framing. On the
      // first failed write the queue latches and unsubscribes the (gone) client.
      let unsubscribe = () => {};
      const writer = createSseWriter(stream, () => unsubscribe());

      const config = await store.read();
      void writer.write({ event: "config", data: JSON.stringify(config) });
      void writer.write({
        event: "services",
        data: JSON.stringify({ services: monitor.services }),
      });
      void writer.write({
        event: "shortcuts",
        data: JSON.stringify({ shortcuts: shortcuts.shortcuts }),
      });
      void writer.write({ event: "nowplaying", data: JSON.stringify(nowPlaying.state) });
      void writer.write({ event: "todos", data: JSON.stringify(await todos.snapshot()) });
      void writer.write({ event: "weather", data: JSON.stringify(weather.state) });

      void writer.write({ event: "theme", data: JSON.stringify(await theme.state()) });

      unsubscribe = bus.subscribe((event) => {
        void writer.write({ event: event.type, data: JSON.stringify(event.data) });
      });
      stream.onAbort(unsubscribe);

      while (!stream.aborted && !writer.failed) {
        await stream.sleep(HEARTBEAT_MS);
        // The client may have disconnected during the sleep; don't write to a dead stream.
        if (stream.aborted || writer.failed) break;
        await writer.write({ event: "ping", data: "" });
      }
    }),
  );
}
