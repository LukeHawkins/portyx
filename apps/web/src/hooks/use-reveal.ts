import { useEffect, useState } from "react";

/**
 * Safety net: an offline or hung daemon (a `queryFn` that never resolves *or*
 * rejects) must never leave a tile stuck hidden. Past this, reveal everything
 * regardless — tiles animate in showing their own empty/offline state.
 */
const REVEAL_TIMEOUT_MS = 700;

/**
 * Latches a per-tile "reveal" flag the moment that tile's content is ready
 * (its query has settled — data *or* error), so the CSS entrance fires when the
 * content actually lands in the DOM, per tile, rather than on mount over a
 * loading placeholder or on a fixed timer that races the daemon. Once a tile is
 * revealed it stays revealed. `ready` is read positionally and must keep a
 * stable length across renders.
 */
export function useReveal(ready: boolean[]): boolean[] {
  const [revealed, setRevealed] = useState<boolean[]>(() => ready.map(() => false));

  // Runs every render (idempotent): latch each item true once its content is
  // ready, and never flip it back. Returning `prev` unchanged avoids a re-render.
  useEffect(() => {
    setRevealed((prev) => {
      let changed = false;
      const next = prev.map((was, i) => {
        const now = was || Boolean(ready[i]);
        if (now !== was) changed = true;
        return now;
      });
      return changed ? next : prev;
    });
  });

  useEffect(() => {
    const t = setTimeout(
      () => setRevealed((prev) => (prev.every(Boolean) ? prev : prev.map(() => true))),
      REVEAL_TIMEOUT_MS,
    );
    return () => clearTimeout(t);
  }, []);

  return revealed;
}
