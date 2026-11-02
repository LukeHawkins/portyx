import { expect, test } from "bun:test";
import { EventBus } from "./event-bus";
import { gateOnActivity } from "./idle-gate";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function setup(graceMs: number) {
  const bus = new EventBus();
  const calls: string[] = [];
  gateOnActivity(
    bus,
    { start: () => calls.push("start"), stop: () => calls.push("stop") },
    graceMs,
  );
  return { bus, calls };
}

test("engines stop only after the grace period once the last client leaves", async () => {
  const { bus, calls } = setup(60);
  const off = bus.subscribe(() => {});
  expect(calls).toEqual(["start"]);
  off();
  expect(calls).toEqual(["start"]);
  await sleep(120);
  expect(calls).toEqual(["start", "stop"]);
});

test("a reconnect within the grace period cancels the stop", async () => {
  const { bus, calls } = setup(60);
  bus.subscribe(() => {})();
  await sleep(20);
  bus.subscribe(() => {});
  await sleep(120);
  expect(calls.includes("stop")).toBe(false);
});
