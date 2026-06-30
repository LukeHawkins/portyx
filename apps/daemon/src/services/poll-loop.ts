/**
 * A self-scheduling poll loop, shared by the daemon's interval-based engines
 * (`ServiceMonitor`, `WeatherService`, `TodoSync`; `NowPlayingMonitor` is
 * event-driven and uses none). Each cycle runs `tick`, then schedules
 * the next one `intervalMs()` later — re-reading the interval each cycle so a
 * config change applies without a restart. The next tick is only scheduled after
 * the previous one settles, so cycles never overlap, and a thrown `tick` is
 * swallowed so a transient failure (a flaky shell-out, a fetch error) never kills
 * the loop. `start()` is idempotent and `stop()` clears the pending timer, so no
 * stray timer outlives the loop. Constructed inert — nothing runs until `start()`.
 */
export interface PollLoopOptions {
  /** The work to run each cycle. Its return value is ignored; a throw is swallowed. */
  tick: () => Promise<unknown> | unknown;
  /** Delay (ms) before the next cycle, read fresh after each tick. */
  intervalMs: () => number;
}

export class PollLoop {
  private readonly run: () => Promise<unknown> | unknown;
  private readonly intervalMs: () => number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;

  constructor(options: PollLoopOptions) {
    this.run = options.tick;
    this.intervalMs = options.intervalMs;
  }

  /** Whether the loop is currently scheduled (handy for gating / diagnostics). */
  get active(): boolean {
    return this.running;
  }

  /** Begin looping with an immediate first tick. Idempotent: a no-op if already running. */
  start(): void {
    if (this.running) return;
    this.running = true;
    const tick = async () => {
      // `stop()` may have fired before this cycle began or during the await below.
      if (!this.running) return;
      try {
        await this.run();
      } catch {
        // A tick failure must never kill the loop.
      }
      if (!this.running) return;
      this.timer = setTimeout(tick, this.intervalMs());
    };
    void tick();
  }

  /** Stop looping and release the pending timer so nothing outlives the loop. */
  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
