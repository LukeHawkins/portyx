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
}
