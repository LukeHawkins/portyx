import type { DaemonEvent } from "@shared";

/** One event serialised for the wire; built once per publish and shared by every client. */
export interface SerializedEvent {
  event: string;
  data: string;
}

/** `frame()` returns the event as an SSE frame, serialising it at most once per publish. */
type Listener = (event: DaemonEvent, frame: () => SerializedEvent) => void;

/**
 * In-process pub/sub for daemon → SSE pushes. Each open `/api/events` stream
 * subscribes; a config mutation (or, later, a service/track change) publishes
 * once and every connected tab converges. No external broker — it's all one
 * always-on process.
 */
export class EventBus {
  private readonly listeners = new Set<Listener>();
  private readonly onActive = new Set<() => void>();
  private readonly onIdle = new Set<() => void>();

  /** Register a listener; returns an unsubscribe function. */
  subscribe(listener: Listener): () => void {
    const wasIdle = this.listeners.size === 0;
    this.listeners.add(listener);
    // 0 → 1: a tab is now watching, so the gated poll loops should resume.
    if (wasIdle) for (const cb of this.onActive) cb();
    return () => {
      const removed = this.listeners.delete(listener);
      // 1 → 0: the last tab closed, so gated loops can idle (near-zero CPU).
      if (removed && this.listeners.size === 0) for (const cb of this.onIdle) cb();
    };
  }

  /** Deliver an event to every current subscriber. */
  publish(event: DaemonEvent): void {
    let cached: SerializedEvent | undefined;
    const frame = () => {
      cached ??= { event: event.type, data: JSON.stringify(event.data) };
      return cached;
    };
    for (const listener of this.listeners) listener(event, frame);
  }

  /**
   * Register lifecycle hooks fired when the subscriber count transitions across
   * zero: `onActive` on 0 → 1 (a tab connected), `onIdle` on 1 → 0 (the last tab
   * left). This is what gates the daemon's poll loops so they only run while a
   * dashboard is actually open — the idle-CPU win for an always-on new-tab page.
   */
  onActivity(onActive: () => void, onIdle: () => void): void {
    this.onActive.add(onActive);
    this.onIdle.add(onIdle);
  }

  /** Number of active subscribers (handy for tests / diagnostics). */
  get size(): number {
    return this.listeners.size;
  }
}
