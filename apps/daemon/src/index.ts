import { existsSync } from "node:fs";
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
  updateCheck,
  weather,
  widgets,
} from "@daemon/app";
import { autoDetectLocationAtStartup, defaultRiceDir, gateOnActivity } from "@daemon/services";
import { ensureRiceGuides } from "@daemon/services/rice-guides";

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
// A 45 s grace period after the last client leaves keeps a tab switch or a new
// tab from stopping and restarting every engine.
gateOnActivity(bus, {
  start: () => {
    monitor.start();
    nowPlaying.start();
    todos.start();
  },
  stop: () => {
    monitor.stop();
    nowPlaying.stop();
    todos.stop();
  },
});

// Weather stays always-on: its interval is long (15 min default), so it costs
// almost nothing idle, and gating it would refetch on every tab open. It pushes
// fresh conditions over SSE; inert until started, so tests fire no real requests.
weather.start();

// Update check: one GitHub request a day at most, the first a few minutes after start. Unref'd
// timer; no request when settings.updateCheck is false or PORTYX_UPDATE_CHECK=off.
updateCheck.start();

// Config backup: subscribe to config writes and run one start-up check. Failures are
// recorded in the backup status and never crash the daemon.
backup.start();

// Live reload: one watcher on the rice folder (theme.css) and one on the config folder
// (config.json, outside edits only). Both release on shutdown. No polling.
theme.start();
// User widgets: scan and compile `<rice>/widgets/` once, then watch it.
widgets.start();
// The generated guides (AGENTS.md, CLAUDE.md, kit types) are written only into a rice folder
// that already exists: starting the daemon never creates it.
const riceDir = defaultRiceDir();
if (existsSync(riceDir)) void ensureRiceGuides(riceDir, port).catch(() => {});
// The first config read can fail for a moment (EMFILE, EIO): retry until the watcher runs.
const startConfigWatcher = (delayMs: number): void => {
  configWatcher.start().catch(() => {
    const timer = setTimeout(() => startConfigWatcher(Math.min(delayMs * 2, 30_000)), delayMs);
    timer.unref?.();
  });
};
startConfigWatcher(1_000);

// launchd stops the agent with SIGTERM. Flush a pending (debounced) backup first so a
// change made in the last 2 s is not lost. `flush` never rejects.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    theme.stop();
    widgets.stop();
    updateCheck.stop();
    configWatcher.stop();
    void backup.flush().finally(() => process.exit(0));
  });
}

// Auto-detect location once at startup, only when the user keeps `location.auto` on.
// Fires in the background and never blocks the server. A stored London default no
// longer triggers it: that sent a real IP lookup (and a real location) into demos.
void autoDetectLocationAtStartup({ store, publish: (e) => bus.publish(e) });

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
