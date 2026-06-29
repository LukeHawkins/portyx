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
