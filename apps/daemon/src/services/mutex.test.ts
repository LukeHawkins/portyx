import { expect, test } from "bun:test";
import { createMutex } from "./mutex";

test("runs sections one at a time, in call order", async () => {
  const mutex = createMutex();
  const order: string[] = [];
  const section = (id: string) => async () => {
    order.push(`start:${id}`);
    await new Promise((r) => setTimeout(r, 5));
    order.push(`end:${id}`);
  };

  await Promise.all([mutex(section("a")), mutex(section("b")), mutex(section("c"))]);

  expect(order).toEqual(["start:a", "end:a", "start:b", "end:b", "start:c", "end:c"]);
});

test("a rejecting section does not wedge the chain", async () => {
  const mutex = createMutex();
  await expect(mutex(() => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
  // The next section still runs.
  await expect(mutex(() => Promise.resolve("ok"))).resolves.toBe("ok");
});

test("serializes a shared-counter read-modify-write without losing updates", async () => {
  const mutex = createMutex();
  let counter = 0;
  const increment = () =>
    mutex(async () => {
      const seen = counter;
      await new Promise((r) => setTimeout(r, 1)); // a window a race could exploit
      counter = seen + 1;
    });

  await Promise.all(Array.from({ length: 20 }, increment));
  expect(counter).toBe(20);
});
