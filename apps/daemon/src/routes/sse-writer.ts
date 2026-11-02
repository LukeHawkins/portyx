import type { SSEMessage } from "hono/streaming";

/** Frames that may wait in one client's queue before the client is dropped as stuck. */
export const DEFAULT_MAX_PENDING = 256;

/** The subset of a Hono SSE stream the serialized writer needs (so it's fakeable in tests). */
export interface SseSink {
  writeSSE(message: SSEMessage): Promise<void>;
}

/** A serialized writer over one SSE stream. */
export interface SseWriter {
  /** Enqueue one frame; resolves when it (and everything before it) has been written. */
  write(message: SSEMessage): Promise<void>;
  /** True once a write has failed — the client is gone and further writes are no-ops. */
  readonly failed: boolean;
}

/**
 * Serialize every write to one SSE stream through a single promise chain, so two
 * sources publishing in the same tick (e.g. `services` + `nowplaying`) can never
 * interleave their `writeSSE` calls and corrupt the SSE framing. The first write
 * failure means the client is gone: it latches `failed`, runs `onFail` exactly
 * once (to unsubscribe the wedged-but-not-aborted client from the bus so it stops
 * accruing work), and short-circuits every later write.
 */
export function createSseWriter(
  sink: SseSink,
  onFail: () => void,
  maxPending = DEFAULT_MAX_PENDING,
): SseWriter {
  let chain: Promise<void> = Promise.resolve();
  let failed = false;
  let pending = 0;

  function fail(): void {
    if (failed) return;
    failed = true;
    onFail();
  }

  function write(message: SSEMessage): Promise<void> {
    if (failed) return chain;
    // A client that does not drain its socket would grow this queue without bound.
    if (pending >= maxPending) {
      fail();
      return chain;
    }
    pending++;
    chain = chain.then(async () => {
      try {
        if (failed) return;
        try {
          await sink.writeSSE(message);
        } catch {
          fail();
        }
      } finally {
        pending--;
      }
    });
    return chain;
  }

  return {
    write,
    get failed() {
      return failed;
    },
  };
}
