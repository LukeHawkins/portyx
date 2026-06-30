import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import { ConfigStore, EventBus } from "@daemon/services";
import type { Hono } from "hono";

let dir: string;
let app: Hono;
let bus: EventBus;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-events-"));
  bus = new EventBus();
  app = createApp(new ConfigStore(dir), bus);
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

test("GET /api/events pushes the six snapshot frames on connect", async () => {
  const res = await app.request("/api/events");
  expect(res.headers.get("content-type")).toContain("text/event-stream");
  if (!res.body) throw new Error("no body");

  const frames = await readFrames(res.body, 6);
  expect(frames.map((f) => f.event)).toEqual([
    "config",
    "services",
    "shortcuts",
    "nowplaying",
    "todos",
    "weather",
  ]);
  // The config frame carries the real document.
  expect(JSON.parse(frames[0].data).settings.theme).toBe("dark");
});

test("a bus.publish after connect is relayed to the stream", async () => {
  const res = await app.request("/api/events");
  if (!res.body) throw new Error("no body");

  // Publish once the snapshot has been consumed; the relayed frame follows.
  const framesPromise = readFrames(res.body, 7);
  // Give the snapshot writes a tick, then publish a services delta.
  await new Promise((r) => setTimeout(r, 10));
  bus.publish({
    type: "services",
    data: {
      services: [{ port: 9999, name: "X", online: true, pinned: true, autoDiscovered: false }],
    },
  });

  const frames = await framesPromise;
  const relayed = frames[6];
  expect(relayed.event).toBe("services");
  expect(JSON.parse(relayed.data).services[0].port).toBe(9999);
});
