import { app, monitor, nowPlaying, shortcutMonitor, weather } from "@daemon/app";

// Bind loopback only: the daemon is the machine's native trust boundary and must
// never be reachable from the LAN (see ARCHITECTURE.md invariants).
const hostname = "127.0.0.1";
// Prod serves the SPA + API on 5050; dev runs the API on 3000 (Vite proxies to it).
// `|| defaultPort` also guards against an empty or non-numeric DAEMON_PORT.
const defaultPort = process.env.NODE_ENV === "production" ? 5050 : 3000;
const port = Number(process.env.DAEMON_PORT) || defaultPort;

// Begin the localhost scan loop now the process is up; it pushes status changes
// over SSE. Inert until started, so importing the app in tests spins no timers.
monitor.start();

// Begin the Now Playing poll loop; it pushes track/play-state changes over SSE.
// Likewise inert until started, so tests spin no real `nowplaying-cli` loop.
nowPlaying.start();

// Begin the weather refresh loop; it fetches from Open-Meteo and pushes over SSE.
// Inert until started, so tests never fire real network requests.
weather.start();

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
  fetch: app.fetch,
};
