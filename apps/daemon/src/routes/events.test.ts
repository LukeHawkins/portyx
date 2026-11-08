import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import { ConfigStore, EventBus, ThemeService } from "@daemon/services";
import type { DaemonEvent } from "@shared";
import { Hono } from "hono";
import { eventRoutes, HEARTBEAT_MS } from "./events";

let dir: string;
let app: Hono;
let bus: EventBus;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-events-"));
  bus = new EventBus();
  app = createApp(new ConfigStore(dir), bus, {
    theme: new ThemeService({ dir: join(dir, "rice") }),
  });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/**
 * Read whole SSE frames from a streamed response until `count` are collected,
 * then abort. Frames are `event: <type>\ndata: <json>\n\n`; we parse the type
 * and raw data of each.
 */
async function readFrames(
  body: ReadableStream<Uint8Array>,
  count: number,
): Promise<Array<{ event: string; data: string }>> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const frames: Array<{ event: string; data: string }> = [];
  let buffer = "";

  try {
    while (frames.length < count) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep = buffer.indexOf("\n\n");
      while (sep !== -1 && frames.length < count) {
        const raw = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const event = raw.match(/^event:\s*(.*)$/m)?.[1] ?? "";
        const data = raw.match(/^data:\s*(.*)$/m)?.[1] ?? "";
        if (event) frames.push({ event, data });
        sep = buffer.indexOf("\n\n");
      }
    }
  } finally {
    await reader.cancel();
  }
  return frames;
}

test("GET /api/events pushes the eight snapshot frames on connect", async () => {
  const res = await app.request("/api/events");
  expect(res.headers.get("content-type")).toContain("text/event-stream");
  if (!res.body) throw new Error("no body");

  const frames = await readFrames(res.body, 8);
  expect(frames.map((f) => f.event)).toEqual([
    "config",
    "services",
    "shortcuts",
    "nowplaying",
    "todos",
    "weather",
    "theme",
    "widgets",
  ]);
  // The config frame carries the real document.
  expect(JSON.parse(frames[0].data).settings.theme).toBe("dark");
});

test("a bus.publish after connect is relayed to the stream", async () => {
  const subscribersBefore = bus.size;
  const res = await app.request("/api/events");
  if (!res.body) throw new Error("no body");

  // Publish once the snapshot has been consumed; the relayed frame follows.
  const framesPromise = readFrames(res.body, 9);
  // Wait until this stream has subscribed to the bus. A fixed sleep raced the
  // subscribe under CPU load and dropped the event (about 1 run in 3).
  const deadline = Date.now() + 2000;
  while (bus.size <= subscribersBefore) {
    if (Date.now() > deadline) throw new Error("the stream never subscribed to the bus");
    await new Promise((r) => setTimeout(r, 1));
  }
  bus.publish({
    type: "services",
    data: {
      services: [{ port: 9999, name: "X", online: true, pinned: true, autoDiscovered: false }],
    },
  });

  const frames = await framesPromise;
  const relayed = frames[8];
  expect(relayed.event).toBe("services");
  expect(JSON.parse(relayed.data).services[0].port).toBe(9999);
});

// ─── Stream hardening ─────────────────────────────────────────────────────────

/** `eventRoutes` over stub dependencies; `readDelay` slows the config read. */
function stubApp(
  eventBus: EventBus,
  limits: { maxStreams?: number; heartbeatMs?: number; maxPending?: number } = {},
  readDelay = 0,
): Hono {
  const store = {
    read: async () => {
      if (readDelay) await new Promise((r) => setTimeout(r, readDelay));
      return { settings: {} };
    },
  };
  const routes = eventRoutes(
    store as never,
    eventBus,
    { services: [] } as never,
    { shortcuts: [] } as never,
    { state: { track: null } } as never,
    { state: { weather: null } } as never,
    { snapshot: async () => ({ todos: [] }) } as never,
    { state: async () => ({}) } as never,
    limits,
  );
  return new Hono().route("/api/events", routes);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("the idle timeout is lifted for the events request", async () => {
  const calls: Array<[Request, number]> = [];
  const server = { timeout: (req: Request, s: number) => calls.push([req, s]) };
  const res = await stubApp(new EventBus()).request("/api/events", {}, {
    server,
  } as unknown as Record<string, unknown>);
  await res.body?.cancel();
  expect(calls).toHaveLength(1);
  expect(calls[0]?.[1]).toBe(0);
});

test("the heartbeat interval is under Bun's 10 s idle timeout", () => {
  expect(HEARTBEAT_MS).toBeLessThan(10_000);
});

test("a ping frame is sent every heartbeat", async () => {
  const res = await stubApp(new EventBus(), { heartbeatMs: 30 }).request("/api/events");
  if (!res.body) throw new Error("no body");
  const frames = await readFrames(res.body, 9);
  expect(frames[7]?.event).toBe("ping");
});

test("an abort during the snapshot loading does not leak a subscriber", async () => {
  const eventBus = new EventBus();
  const res = await stubApp(eventBus, {}, 80).request("/api/events");
  expect(eventBus.size).toBe(1); // subscribed before the slow read
  await res.body?.cancel(); // client leaves while the snapshot loads
  await sleep(200);
  expect(eventBus.size).toBe(0);
});

test("an event published while snapshots load is delivered after them", async () => {
  const eventBus = new EventBus();
  const res = await stubApp(eventBus, {}, 50).request("/api/events");
  eventBus.publish({ type: "theme", data: { marker: "late" } } as unknown as DaemonEvent);
  if (!res.body) throw new Error("no body");
  const frames = await readFrames(res.body, 8);
  expect(frames[7]).toEqual({ event: "theme", data: '{"marker":"late"}' });
  expect(frames[6]?.event).toBe("theme");
  expect(frames[6]?.data).toBe("{}");
});

test("a publish is serialised once for several open streams", async () => {
  const eventBus = new EventBus();
  const a = stubApp(eventBus);
  const responses = await Promise.all([1, 2, 3].map(() => a.request("/api/events")));
  await sleep(50);
  let serialised = 0;
  eventBus.publish({
    type: "theme",
    data: {
      toJSON() {
        serialised++;
        return { n: 1 };
      },
    },
  } as unknown as DaemonEvent);
  expect(serialised).toBe(1);
  for (const r of responses) await r.body?.cancel();
});

test("the open stream count is capped; a closed stream frees a slot", async () => {
  const a = stubApp(new EventBus(), { maxStreams: 2 });
  const r1 = await a.request("/api/events");
  const r2 = await a.request("/api/events");
  const r3 = await a.request("/api/events");
  expect(r1.status).toBe(200);
  expect(r2.status).toBe(200);
  expect(r3.status).toBe(503);
  await r1.body?.cancel();
  await sleep(100);
  const r4 = await a.request("/api/events");
  expect(r4.status).toBe(200);
  await r2.body?.cancel();
  await r4.body?.cancel();
});
