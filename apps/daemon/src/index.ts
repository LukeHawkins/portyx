import { app, monitor } from "@daemon/app";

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

console.log(`portyx daemon listening on http://${hostname}:${port}`);

export default {
  hostname,
  port,
  fetch: app.fetch,
};
