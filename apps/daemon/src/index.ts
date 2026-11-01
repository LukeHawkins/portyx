import {
  app,
  backup,
  bus,
  configWatcher,
  monitor,
  nowPlaying,
  shortcutMonitor,
  store,
  theme,
  todos,
  weather,
} from "@daemon/app";
import { detectLocationByIp } from "@daemon/services";

// Bind loopback only: the daemon is the machine's native trust boundary and must
// never be reachable from the LAN (see ARCHITECTURE.md invariants).
const hostname = "127.0.0.1";
// Prod serves the SPA + API on 37292; dev runs the API on 37291 (Vite proxies to it).
// `|| defaultPort` also guards against an empty or non-numeric DAEMON_PORT.
const defaultPort = process.env.NODE_ENV === "production" ? 37292 : 37291;
const port = Number(process.env.DAEMON_PORT) || defaultPort;

// Gate the live engines on whether any tab is watching: the service scan (poll),
// the to-do/Reminders poll, and the Now Playing `media-control stream`. For an
// always-on new-tab page the big idle-CPU win is to stop them when no `/api/events`
// client is connected and resume the moment one is — keeping the daemon near-zero
// CPU in the common case (no tab open). See ARCHITECTURE.md.
bus.onActivity(
  () => {
    monitor.start();
    nowPlaying.start();
    todos.start();
  },
  () => {
    monitor.stop();
    nowPlaying.stop();
    todos.stop();
  },
);

// Weather stays always-on: its interval is long (15 min default), so it costs
// almost nothing idle, and gating it would refetch on every tab open. It pushes
// fresh conditions over SSE; inert until started, so tests fire no real requests.
weather.start();

// Config backup: subscribe to config writes and run one start-up check. Failures are
// recorded in the backup status and never crash the daemon.
backup.start();

// Live reload: one watcher on the rice folder (theme.css) and one on the config folder
// (config.json, outside edits only). Both release on shutdown. No polling.
theme.start();
void configWatcher.start().catch(() => {});

// launchd stops the agent with SIGTERM. Flush a pending (debounced) backup first so a
// change made in the last 2 s is not lost. `flush` never rejects.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    theme.stop();
    configWatcher.stop();
    void backup.flush().finally(() => process.exit(0));
  });
}

// Auto-detect location once at startup when still at the London installation default.
// Fires in the background and never blocks the server. Uses exact default coords as
// the sentinel so a user who has manually set a location (even to London) is not overridden.
const DEFAULT_LOCATION_LAT = Number(process.env.DEFAULT_LAT) || 51.5074;
const DEFAULT_LOCATION_LON = Number(process.env.DEFAULT_LON) || -0.1278;
void (async () => {
  const config = await store.read();
  const { lat, lon } = config.settings.location;
  if (lat === DEFAULT_LOCATION_LAT && lon === DEFAULT_LOCATION_LON) {
    const detected = await detectLocationByIp();
    if (detected) {
      const next = await store.patchSettings({ location: detected });
      bus.publish({ type: "config", data: next });
    }
  }
})().catch(() => {});

// Resolve the saved shortcuts once and warm their favicon/title cache in the
// background; resolved views (and any cached icons) push out over SSE as they land.
// Background failures (network, disk) are swallowed — they must never crash the daemon.
void shortcutMonitor
  .refresh()
  .then(() => shortcutMonitor.warm())
  .catch(() => {});

console.log(`portyx daemon listening on http://${hostname}:${port}`);

export default {
  hostname,
  port,
  // Hand Bun's server to Hono (as `c.env.server`) so a route can lift the idle timeout.
  fetch: (req: Request, server: unknown) => app.fetch(req, { server }),
};
