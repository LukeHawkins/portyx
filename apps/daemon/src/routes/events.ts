import type {
  ConfigStore,
  EventBus,
  NowPlayingMonitor,
  SerializedEvent,
  ServiceMonitor,
  ShortcutMonitor,
  ThemeService,
  TodoSync,
  WeatherService,
  WidgetStore,
} from "@daemon/services";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { disableIdleTimeout } from "./idle-timeout";
import { createSseWriter } from "./sse-writer";

/**
 * Heartbeat interval (ms). Kept under Bun's 10 s default idle timeout as a second
 * guard: the idle timeout is also lifted per request, but a ping that arrives
 * sooner than 10 s keeps the stream alive even if that lift is ever lost.
 */
export const HEARTBEAT_MS = 8_000;

/** Most simultaneous event streams; further connects get 503. */
export const MAX_STREAMS = 32;

/**
 * `GET /api/events` — the SSE channel. On connect it pushes the current config,
 * services, shortcuts, now-playing, to-dos, weather, theme, and widgets snapshots so a freshly-opened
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
  limits: { maxStreams?: number; heartbeatMs?: number; maxPending?: number } = {},
  widgets?: WidgetStore,
): Hono {
  const maxStreams = limits.maxStreams ?? MAX_STREAMS;
  const heartbeatMs = limits.heartbeatMs ?? HEARTBEAT_MS;
  let open = 0;
  return new Hono().get("/", (c) => {
    if (open >= maxStreams) {
      return c.json({ error: "too many event streams", code: "too_many_streams" }, 503);
    }
    // The 10 s idle timeout would drop this long-lived stream (and restart every engine).
    disableIdleTimeout(c.env, c.req.raw);
    open++;
    return streamSSE(c, async (stream) => {
      let unsubscribe = () => {};
      // Free the slot as soon as the client leaves, not when the heartbeat sleep ends.
      let released = false;
      const release = () => {
        unsubscribe();
        if (!released) {
          released = true;
          open--;
        }
      };
      try {
        // All writes for this stream go through one serialized queue, so concurrent
        // publishes can't interleave `writeSSE` calls. On the first failed write (or a
        // queue past its limit) the queue latches and unsubscribes the client.
        const writer = createSseWriter(stream, () => unsubscribe(), limits.maxPending);

        // Subscribe before any await, so an early abort cannot leak a subscriber.
        // Events that arrive while the snapshots load are held, then sent after them
        // (a stale snapshot must never overwrite a newer event).
        let ready = false;
        const held: Array<() => SerializedEvent> = [];
        unsubscribe = bus.subscribe((_event, frame) => {
          if (ready) void writer.write(frame());
          else held.push(frame);
        });
        stream.onAbort(release);
        if (stream.aborted) return;

        const [config, todoSnapshot, themeState, widgetsState] = await Promise.all([
          store.read(),
          todos.snapshot(),
          theme.state(),
          widgets?.response(),
        ]);
        if (stream.aborted) return;
        const send = (event: string, data: unknown) =>
          void writer.write({ event, data: JSON.stringify(data) });
        send("config", config);
        send("services", { services: monitor.services });
        send("shortcuts", { shortcuts: shortcuts.shortcuts });
        send("nowplaying", nowPlaying.state);
        send("todos", todoSnapshot);
        send("weather", weather.state);
        send("theme", themeState);
        if (widgetsState) send("widgets", widgetsState);
        ready = true;
        for (const frame of held) void writer.write(frame());
        held.length = 0;

        while (!stream.aborted && !writer.failed) {
          await stream.sleep(heartbeatMs);
          // The client may have disconnected during the sleep; don't write to a dead stream.
          if (stream.aborted || writer.failed) break;
          await writer.write({ event: "ping", data: "" });
        }
      } finally {
        release();
      }
    });
  });
}
