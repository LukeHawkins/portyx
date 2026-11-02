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

export interface ServiceMonitorOptions {
  /** Probing surface — defaulted to the real macOS one; tests inject fakes. */
  probes?: ServiceProbes;
  /** Fixed scan interval (ms). When unset, each cycle reads it from the config. */
  intervalMs?: number;
  /** Minimum time between `discover()` (`lsof`) runs. Default 15 s; `0` discovers on every scan. */
  discoverIntervalMs?: number;
}

/**
 * The localhost status engine. On a cheap interval it discovers listening ports
 * (`lsof`), TCP-probes each candidate for real up/down, and merges the result
 * with the user's pins into a `ServiceStatus[]` snapshot. It only publishes on
 * the event bus when the snapshot actually changes (the debounce), so idle tabs
 * get nothing and a flipping service pushes exactly one update. HTTP title/favicon
 * are fetched once per port and cached until the port drops, to keep scans light.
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

  constructor(store: ConfigStore, bus: EventBus, options: ServiceMonitorOptions = {}) {
    this.store = store;
    this.bus = bus;
    this.probes = options.probes ?? defaultProbes;
    this.fixedInterval = options.intervalMs;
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
    const discovered = this.known;
    const byPort = new Map<number, ListeningPort>(discovered.map((d) => [d.port, d]));
    const pinByPort = new Map(config.services.map((p) => [p.port, p]));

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
   * Fetch HTTP metadata for newly-online ports (cached), and drop entries for
   * ports that went offline so a restarted service re-fetches its title/icon.
   */
  private async refreshMeta(online: Set<number>): Promise<void> {
    for (const port of this.metaCache.keys()) {
      if (!online.has(port)) this.metaCache.delete(port);
    }
    const missing = [...online].filter((port) => !this.metaCache.has(port));
    await Promise.all(
      missing.map(async (port) => {
        this.metaCache.set(port, await this.probes.meta(port));
      }),
    );
  }
}
