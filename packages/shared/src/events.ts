import type { PortyxConfig } from "./config";

/**
 * Events the daemon pushes over the `/api/events` SSE channel. The `type` is the
 * SSE event name; `data` is the JSON payload. A discriminated union so adding a
 * channel (services, now-playing) later is one new member here.
 */
export type DaemonEvent = { type: "config"; data: PortyxConfig };

/** The SSE event names the daemon emits, including the keep-alive heartbeat. */
export type DaemonEventType = DaemonEvent["type"] | "ping";
