import { describe, expect, test } from "bun:test";
import type { SSEMessage } from "hono/streaming";
import { createSseWriter } from "./sse-writer";

/** A fake sink that records the order of write start/end with an async gap between. */
function recordingSink() {
  const order: string[] = [];
  return {
    order,
    sink: {
      async writeSSE(message: SSEMessage): Promise<void> {
        order.push(`start:${message.event}`);
        // Yield to the event loop mid-write: an unserialized writer would let a
        // second write begin here, interleaving the frames.
        await new Promise((r) => setTimeout(r, 0));
        order.push(`end:${message.event}`);
      },
    },
  };
}

describe("createSseWriter", () => {
  test("serializes concurrent writes so frames never interleave", async () => {
    const { order, sink } = recordingSink();
    const writer = createSseWriter(sink, () => {});

    // Two near-simultaneous publishes (e.g. services + nowplaying in one tick),
    // fired without awaiting between them.
    writer.write({ event: "services", data: "a" });
    await writer.write({ event: "nowplaying", data: "b" });

    expect(order).toEqual(["start:services", "end:services", "start:nowplaying", "end:nowplaying"]);
  });

  test("preserves enqueue order across many writes", async () => {
    const { order, sink } = recordingSink();
    const writer = createSseWriter(sink, () => {});

    const events = ["config", "services", "shortcuts", "nowplaying", "weather"];
    for (const event of events) writer.write({ event, data: "" });
    await writer.write({ event: "ping", data: "" });

    expect(order).toEqual([...events, "ping"].flatMap((e) => [`start:${e}`, `end:${e}`]));
  });

  test("latches failed and runs onFail once on the first write error", async () => {
    let fails = 0;
    const writer = createSseWriter(
      {
        writeSSE() {
          return Promise.reject(new Error("client gone"));
        },
      },
      () => {
        fails++;
      },
    );

    await writer.write({ event: "services", data: "a" });
    expect(writer.failed).toBe(true);
    expect(fails).toBe(1);

    // Subsequent writes are no-ops and don't re-trigger onFail.
    await writer.write({ event: "nowplaying", data: "b" });
    expect(fails).toBe(1);
  });

  test("does not write after failure", async () => {
    const written: string[] = [];
    let calls = 0;
    const writer = createSseWriter(
      {
        async writeSSE(message: SSEMessage): Promise<void> {
          calls++;
          if (calls === 1) throw new Error("boom");
          written.push(String(message.event));
        },
      },
      () => {},
    );

    await writer.write({ event: "services", data: "a" });
    await writer.write({ event: "weather", data: "b" });
    expect(written).toEqual([]);
  });
});

describe("createSseWriter queue limit", () => {
  test("drops a client whose queue grows past the limit", () => {
    let fails = 0;
    let release: () => void = () => {};
    const stuck = new Promise<void>((r) => {
      release = r;
    });
    const writer = createSseWriter({ writeSSE: () => stuck }, () => fails++, 3);
    for (let i = 0; i < 10; i++) void writer.write({ event: "x", data: String(i) });
    expect(writer.failed).toBe(true);
    expect(fails).toBe(1);
    release();
  });

  test("a client that keeps up is never dropped", async () => {
    const writer = createSseWriter({ writeSSE: async () => {} }, () => {}, 3);
    for (let i = 0; i < 50; i++) await writer.write({ event: "x", data: "" });
    expect(writer.failed).toBe(false);
  });
});
