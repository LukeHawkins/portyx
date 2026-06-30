import { expect, test } from "bun:test";
import { PollLoop } from "./poll-loop";

/** Resolve after `ms` real milliseconds (the loop schedules with real timers). */
function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

test("start() runs an immediate first tick, then keeps ticking on the interval", async () => {
  let ticks = 0;
  const loop = new PollLoop({
    tick: () => {
      ticks++;
    },
    intervalMs: () => 10,
  });

  loop.start();
  expect(loop.active).toBe(true);
  await wait(35); // immediate + ~3 interval ticks
  loop.stop();

  expect(ticks).toBeGreaterThanOrEqual(3);
});

test("start() is idempotent — a second call doesn't double the cadence", async () => {
  let ticks = 0;
  const loop = new PollLoop({
    tick: () => {
      ticks++;
    },
    intervalMs: () => 10,
  });

  loop.start();
  loop.start(); // no-op; must not spin a second concurrent loop
  await wait(35);
  loop.stop();

  // A doubled loop would land ~8 ticks in this window; one loop lands ~4.
  expect(ticks).toBeLessThanOrEqual(5);
});

test("cycles never overlap — the next tick waits for the previous to settle", async () => {
  let inFlight = 0;
  let maxConcurrent = 0;
  const loop = new PollLoop({
    tick: async () => {
      inFlight++;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      await wait(15); // a tick that outlasts the interval
      inFlight--;
    },
    intervalMs: () => 5,
  });

  loop.start();
  await wait(60);
  loop.stop();

  expect(maxConcurrent).toBe(1);
});

test("a thrown tick doesn't kill the loop", async () => {
  let ticks = 0;
  const loop = new PollLoop({
    tick: () => {
      ticks++;
      throw new Error("boom");
    },
    intervalMs: () => 10,
  });

  loop.start();
  await wait(35);
  loop.stop();

  expect(ticks).toBeGreaterThanOrEqual(2);
});

test("stop() halts ticking and leaves no timer running", async () => {
  let ticks = 0;
  const loop = new PollLoop({
    tick: () => {
      ticks++;
    },
    intervalMs: () => 10,
  });

  loop.start();
  await wait(25);
  loop.stop();
  expect(loop.active).toBe(false);
  const after = ticks;

  await wait(30);
  expect(ticks).toBe(after); // no further ticks after stop
});

test("re-reads intervalMs each cycle so a config change applies without restart", async () => {
  let interval = 5;
  let ticks = 0;
  const loop = new PollLoop({
    tick: () => {
      ticks++;
    },
    intervalMs: () => interval,
  });

  loop.start();
  await wait(30); // fast cadence
  const fast = ticks;
  interval = 1000; // slow it right down
  await wait(40);
  loop.stop();

  // After slowing, at most one more tick should have landed.
  expect(ticks - fast).toBeLessThanOrEqual(1);
  expect(fast).toBeGreaterThanOrEqual(3);
});
