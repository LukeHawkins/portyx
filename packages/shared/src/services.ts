/**
 * Localhost services contract. The daemon derives live up/down status from
 * `lsof` discovery + TCP probes and pushes it to the SPA over SSE; the browser
 * never probes anything itself (see ARCHITECTURE.md). User pins live in the
 * config document (`ServicePin`); this is the runtime view layered over them.
 */

/** One localhost service as the dashboard sees it — keyed by port. */
export interface ServiceStatus {
  /** TCP port — the stable identity of a service (one entry per port). */
  port: number;
  /** Display name: user override → fetched HTTP title → process command → `Port N`. */
  name: string;
  /** Whether a TCP connect to the port currently succeeds. */
  online: boolean;
  /** Whether the user has pinned this service (persisted across restarts/offline). */
  pinned: boolean;
  /** Whether `lsof` currently reports the port listening (vs. only present as a pin). */
  autoDiscovered: boolean;
  /** Best-effort favicon URL on the service's own origin, when one was found. */
  icon?: string;
  /** Display group inherited from the service's pin — used to collapse related services. */
  group?: string;
  /**
   * Whether the port answered an HTTP request (a web server such as a dev server),
   * not only a TCP connect. The daemon always sets it; the tile can hide non-HTTP ports.
   */
  http?: boolean;
}

/** The live services snapshot — the `/api/services` body and the SSE `services` payload. */
export interface ServicesResponse {
  services: ServiceStatus[];
}
