import type { SSEMessage } from "hono/streaming";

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
export function createSseWriter(sink: SseSink, onFail: () => void): SseWriter {
  let chain: Promise<void> = Promise.resolve();
  let failed = false;

  function write(message: SSEMessage): Promise<void> {
    chain = chain.then(async () => {
      if (failed) return;
      try {
        await sink.writeSSE(message);
      } catch {
        failed = true;
        onFail();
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
