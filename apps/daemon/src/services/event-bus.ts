import type { DaemonEvent } from "@shared";

type Listener = (event: DaemonEvent) => void;

/**
 * In-process pub/sub for daemon → SSE pushes. Each open `/api/events` stream
 * subscribes; a config mutation (or, later, a service/track change) publishes
 * once and every connected tab converges. No external broker — it's all one
 * always-on process.
 */
export class EventBus {
  private readonly listeners = new Set<Listener>();

  /** Register a listener; returns an unsubscribe function. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Deliver an event to every current subscriber. */
  publish(event: DaemonEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  /** Number of active subscribers (handy for tests / diagnostics). */
  get size(): number {
    return this.listeners.size;
  }
}
