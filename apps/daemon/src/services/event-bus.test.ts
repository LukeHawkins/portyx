import { expect, test } from "bun:test";
import type { DaemonEvent } from "@shared";
import { EventBus } from "./event-bus";

const sample: DaemonEvent = {
  type: "config",
  data: { services: [], shortcuts: [], settings: {} as never },
};

test("publish() delivers to every subscriber", () => {
  const bus = new EventBus();
  const seen: DaemonEvent[] = [];
  bus.subscribe((e) => seen.push(e));
  bus.subscribe((e) => seen.push(e));

  bus.publish(sample);

  expect(seen).toHaveLength(2);
  expect(seen[0]).toBe(sample);
});

test("unsubscribe() stops further delivery", () => {
  const bus = new EventBus();
  let count = 0;
  const off = bus.subscribe(() => {
    count++;
  });

  bus.publish(sample);
  off();
  bus.publish(sample);

  expect(count).toBe(1);
  expect(bus.size).toBe(0);
});

test("onActivity fires onActive on 0→1 and onIdle on 1→0", () => {
  const bus = new EventBus();
  const events: string[] = [];
  bus.onActivity(
    () => events.push("active"),
    () => events.push("idle"),
  );

  const off1 = bus.subscribe(() => {});
  const off2 = bus.subscribe(() => {}); // second subscriber: no transition across zero
  expect(events).toEqual(["active"]);

  off1(); // still one left: no idle yet
  expect(events).toEqual(["active"]);

  off2(); // last one leaves: idle
  expect(events).toEqual(["active", "idle"]);

  bus.subscribe(() => {}); // back to active
  expect(events).toEqual(["active", "idle", "active"]);
});

test("onActivity ignores a redundant unsubscribe (no spurious idle)", () => {
  const bus = new EventBus();
  let idles = 0;
  bus.onActivity(
    () => {},
    () => idles++,
  );

  const off = bus.subscribe(() => {});
  off();
  off(); // calling twice must not re-fire onIdle
  expect(idles).toBe(1);
});

test("gating a PollLoop on onActivity: runs while subscribed, idles when empty, resumes on reconnect", async () => {
  const { PollLoop } = await import("./poll-loop");
  const bus = new EventBus();
  let ticks = 0;
  const loop = new PollLoop({
    tick: () => {
      ticks++;
    },
    intervalMs: () => 10,
  });
  // Mirror the daemon entry wiring (index.ts).
  bus.onActivity(
    () => loop.start(),
    () => loop.stop(),
  );

  const off = bus.subscribe(() => {});
  expect(loop.active).toBe(true);
  expect(ticks).toBe(1); // immediate refresh on first subscribe

  off();
  expect(loop.active).toBe(false); // last tab left → idle
  const idleCount = ticks;
  await new Promise((r) => setTimeout(r, 30));
  expect(ticks).toBe(idleCount); // no ticks while idle

  bus.subscribe(() => {});
  expect(loop.active).toBe(true);
  expect(ticks).toBe(idleCount + 1); // immediate refresh on reconnect
});

test("publish() serialises the event once, however many subscribers", () => {
  const bus = new EventBus();
  let serialised = 0;
  const event = {
    type: "config",
    data: {
      toJSON() {
        serialised++;
        return { ok: true };
      },
    },
  } as unknown as DaemonEvent;
  const frames: string[] = [];
  for (let i = 0; i < 5; i++) bus.subscribe((_e, frame) => frames.push(frame().data));
  bus.publish(event);
  expect(frames).toEqual(Array(5).fill('{"ok":true}'));
  expect(serialised).toBe(1);
});
