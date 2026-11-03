/**
 * Response shape for `GET /api/health`. The first member of the web↔daemon API
 * contract: both sides import this so a shape change is a single edit here.
 */
export interface HealthResponse {
  status: "ok";
  /** Stable service identifier, e.g. `portyx-daemon`. */
  service: string;
  /** ISO-8601 timestamp of when the response was produced. */
  timestamp: string;
  /**
   * Problems the user must know about, shown as a banner by the web app. The daemon
   * always sets this (empty when all is well).
   */
  warnings?: HealthWarning[];
}

/** A problem with the data folder that the dashboard must surface, never hide. */
export interface HealthWarning {
  /**
   * config_recovered: config.json was unreadable at start; it was moved aside (never
   * deleted) and defaults were loaded. config_read_only: the data folder cannot be
   * written, so changes are not saved. config_edit_ignored: a hand or AI edit of
   * config.json was refused (the message names the first problem); the file was kept
   * as `file` before any later write, and the running config did not change.
   */
  code: "config_recovered" | "config_read_only" | "config_edit_ignored";
  /** One plain sentence for the user. */
  message: string;
  /** Base name of the moved-aside file (config_recovered only), never a full path. */
  file?: string;
}
