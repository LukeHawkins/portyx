import { app } from "@daemon/app";

const port = Number(process.env.DAEMON_PORT ?? 3000);

console.log(`portyx daemon listening on http://localhost:${port}`);

export default {
  port,
  fetch: app.fetch,
};
