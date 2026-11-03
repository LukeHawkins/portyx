import type { ServiceStatus } from "@shared";
import type { ConfigStore } from "./config-store";
import type { EventBus } from "./event-bus";
import { PollLoop } from "./poll-loop";
import {
  defaultProbes,
  type ListeningPort,
  type ServiceMeta,
  type ServiceProbes,
} from "./port-probe";

/** Fallback scan interval when the config doesn't specify one. */
const DEFAULT_INTERVAL_MS = 5_000;

/**
 * How often `lsof` runs to find new listening ports. `lsof` is the costly part of a
 * scan, so the 5 s tick only probes pinned and already-known ports in between.
 */
const DEFAULT_DISCOVER_MS = 15_000;

/**
 * How many scans re-try a port whose HTTP probe came back empty (a dev server can bind
 * before it answers). After this many empty results the port counts as non-HTTP.
 */
const META_MAX_ATTEMPTS = 6;

/** The port this daemon listens on (same rule as `index.ts`). */
function daemonPort(): number {
  return Number(process.env.DAEMON_PORT) || (process.env.NODE_ENV === "production" ? 37292 : 37291);
}

export interface ServiceMonitorOptions {
  /** Probing surface — defaulted to the real macOS one; tests inject fakes. */
  probes?: ServiceProbes;
  /** Fixed scan interval (ms). When unset, each cycle reads it from the config. */
  intervalMs?: number;
  /** Minimum time between `discover()` (`lsof`) runs. Default 15 s; `0` discovers on every scan. */
  discoverIntervalMs?: number;
  /** The daemon's own listening port, left out of the list. Default: this process's `DAEMON_PORT`. */
  ownPort?: () => number;
}

/**
 * The localhost status engine. On a cheap interval it discovers listening ports
 * (`lsof`), TCP-probes each candidate for real up/down, and merges the result
 * with the user's pins into a `ServiceStatus[]` snapshot. It only publishes on
 * the event bus when the snapshot actually changes (the debounce), so idle tabs
 * get nothing and a flipping service pushes exactly one update. HTTP title/favicon
 * are cached per port until the port drops, to keep scans light. An empty result (the
 * server did not answer yet) is not cached: it is retried on later scans, up to a limit.
 * The daemon's own port is never listed.
 */
export class ServiceMonitor {
  private readonly store: ConfigStore;
  private readonly bus: EventBus;
  private readonly probes: ServiceProbes;
  private readonly fixedInterval?: number;
  private readonly discoverMs: number;
  /** Listening ports from the last `discover()`, reused between `lsof` runs. */
  private known: ListeningPort[] = [];
  private lastDiscoverAt = Number.NEGATIVE_INFINITY;

  private snapshot: ServiceStatus[] = [];
  private intervalMs = DEFAULT_INTERVAL_MS;
  private readonly loop: PollLoop;
  /** Per-port HTTP metadata, fetched once while online and dropped when offline. */
  private readonly metaCache = new Map<number, ServiceMeta>();
  /** Empty meta results per port, for ports that are still being retried. */
  private readonly metaMisses = new Map<number, number>();
  private readonly ownPort: () => number;

  constructor(store: ConfigStore, bus: EventBus, options: ServiceMonitorOptions = {}) {
    this.store = store;
    this.bus = bus;
    this.probes = options.probes ?? defaultProbes;
    this.fixedInterval = options.intervalMs;
    this.ownPort = options.ownPort ?? daemonPort;
    this.discoverMs = options.discoverIntervalMs ?? DEFAULT_DISCOVER_MS;
    this.loop = new PollLoop({ tick: () => this.refresh(), intervalMs: () => this.intervalMs });
  }

  /** The latest snapshot — what a freshly-connected SSE client / GET is given. */
  get services(): ServiceStatus[] {
    return this.snapshot;
  }

  /** Begin the scan loop (immediate first scan). Idempotent; cycles never overlap. */
  start(): void {
    this.loop.start();
  }

  /** Stop the scan loop and release the pending timer. */
  stop(): void {
    this.loop.stop();
  }

  /**
   * Run one scan cycle and return the (possibly unchanged) snapshot. Publishes a
   * `services` event only when the snapshot differs from the last one. Safe to
   * call directly (e.g. after a pin mutation) to refresh immediately.
   */
  async refresh(): Promise<ServiceStatus[]> {
    const config = await this.store.read();
    this.intervalMs = this.fixedInterval ?? config.settings.intervals.services;

    // `lsof` runs on its own slower cadence; a scan tick can land a little early, so allow
    // half a tick of slack. Between runs, reuse the known ports (probed below every tick).
    const now = Date.now();
    const freshScan = now - this.lastDiscoverAt >= this.discoverMs - this.intervalMs / 2;
    if (freshScan) {
      this.known = await this.probes.discover();
      this.lastDiscoverAt = now;
    }
    const own = this.ownPort();
    const discovered = this.known.filter((d) => d.port !== own);
    const byPort = new Map<number, ListeningPort>(discovered.map((d) => [d.port, d]));
    const pinByPort = new Map(
      config.services.filter((p) => p.port !== own).map((p) => [p.port, p]),
    );

    // Probe everything we'd display: every listening port plus every pin (a pin
    // on a port that isn't listening is shown offline rather than vanishing).
    let ports = [...new Set([...byPort.keys(), ...pinByPort.keys()])];
    const online = new Set<number>();
    await Promise.all(
      ports.map(async (port) => {
        if (await this.probes.probe(port)) online.add(port);
      }),
    );

    if (!freshScan) {
      // A known port that stopped answering leaves the list now, not at the next `lsof`.
      this.known = this.known.filter((d) => online.has(d.port));
      ports = ports.filter((port) => online.has(port) || pinByPort.has(port));
    }
    await this.refreshMeta(online);

    const next = ports
      .map<ServiceStatus>((port) => {
        const pin = pinByPort.get(port);
        const meta = this.metaCache.get(port);
        const command = byPort.get(port)?.command;
        const status: ServiceStatus = {
          port,
          http: meta?.http === true,
          // Precedence: explicit user override → fetched title → process command → fallback.
          name: pin?.name ?? meta?.title ?? command ?? `Port ${port}`,
          online: online.has(port),
          pinned: pin !== undefined,
          autoDiscovered: byPort.has(port),
        };
        const icon = pin?.icon ?? meta?.icon;
        if (icon) status.icon = icon;
        if (pin?.group) status.group = pin.group;
        return status;
      })
      // Pinned services lead, then by port — a stable order so the diff is meaningful.
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.port - b.port);

    if (JSON.stringify(next) !== JSON.stringify(this.snapshot)) {
      this.snapshot = next;
      this.bus.publish({ type: "services", data: { services: next } });
    }
    return this.snapshot;
  }

  /**
   * Fetch HTTP metadata for online ports that have none cached, and drop entries for
   * ports that went offline so a restarted service re-fetches its title/icon. An empty
   * result is not cached (the server may not answer HTTP yet) until it repeats
   * `META_MAX_ATTEMPTS` times.
   */
  private async refreshMeta(online: Set<number>): Promise<void> {
    for (const port of [...this.metaCache.keys(), ...this.metaMisses.keys()]) {
      if (!online.has(port)) {
        this.metaCache.delete(port);
        this.metaMisses.delete(port);
      }
    }
    const missing = [...online].filter((port) => !this.metaCache.has(port));
    await Promise.all(
      missing.map(async (port) => {
        const meta = await this.probes.meta(port);
        const empty = meta.http !== true && meta.title === undefined && meta.icon === undefined;
        const misses = (this.metaMisses.get(port) ?? 0) + 1;
        if (empty && misses < META_MAX_ATTEMPTS) {
          this.metaMisses.set(port, misses);
          return;
        }
        this.metaMisses.delete(port);
        this.metaCache.set(port, meta);
      }),
    );
  }
}
