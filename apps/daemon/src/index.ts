import { app } from "@daemon/app";

// Bind loopback only: the daemon is the machine's native trust boundary and must
// never be reachable from the LAN (see ARCHITECTURE.md invariants). `|| 3000`
// also guards against an empty or non-numeric DAEMON_PORT.
const hostname = "127.0.0.1";
const port = Number(process.env.DAEMON_PORT) || 3000;

console.log(`portyx daemon listening on http://${hostname}:${port}`);

export default {
  hostname,
  port,
  fetch: app.fetch,
};
