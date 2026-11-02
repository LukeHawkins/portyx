/** Time the engines keep running after the last client leaves (ms). */
export const IDLE_GRACE_MS = 45_000;

export interface IdleGateBus {
  onActivity(onActive: () => void, onIdle: () => void): void;
}

/**
 * Gate the live engines on client presence, with a grace period. The last client
 * leaving arms a timer; `stop` runs only when it fires. A client that connects
 * first cancels it, so a tab switch or reload never stops and restarts the engines.
 * `start` runs on every 0 to 1 transition (engines' `start` is idempotent).
 */
export function gateOnActivity(
  bus: IdleGateBus,
  engines: { start: () => void; stop: () => void },
  graceMs = IDLE_GRACE_MS,
): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  bus.onActivity(
    () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      engines.start();
    },
    () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        engines.stop();
      }, graceMs);
    },
  );
}
