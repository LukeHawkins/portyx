import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { importOrReload } from "./lazy-reload";

beforeEach(() => sessionStorage.clear());
afterEach(() => sessionStorage.clear());

/** Fails the test by timeout instead of hanging the run when `p` never settles. */
function within(p: Promise<unknown>, ms = 200): Promise<"settled" | "pending"> {
  return Promise.race([
    p.then(
      () => "settled" as const,
      () => "settled" as const,
    ),
    new Promise<"pending">((r) => setTimeout(() => r("pending"), ms)),
  ]);
}

const stale = () => Promise.reject(new Error("Failed to fetch dynamically imported module"));

test("a chunk that loads is returned and never reloads", async () => {
  const reload = mock(() => {});
  expect(await importOrReload(() => Promise.resolve("ok"), reload)).toBe("ok");
  expect(reload).not.toHaveBeenCalled();
});

test("a failed chunk reloads the page once and stays pending", async () => {
  const reload = mock(() => {});
  let settled = false;
  void importOrReload(stale, reload).finally(() => {
    settled = true;
  });
  await new Promise((r) => setTimeout(r, 10));
  expect(reload).toHaveBeenCalledTimes(1);
  expect(settled).toBe(false);
});

test("a second failure right after the reload rethrows instead of looping", async () => {
  const reload = mock(() => {});
  void importOrReload(stale, reload);
  await new Promise((r) => setTimeout(r, 10));
  // Race against a timer: a regression that reloads again stays pending and must fail, not hang.
  const second = importOrReload(stale, reload);
  expect(await within(second)).toBe("settled");
  await expect(second).rejects.toThrow("dynamically imported");
  expect(reload).toHaveBeenCalledTimes(1);
});

test("a failure more than 30 s after the last reload reloads again", async () => {
  const reload = mock(() => {});
  sessionStorage.setItem("portyx.chunkReload", String(Date.now() - 31_000));
  // Reload path: stays pending, so race it against a timer. Never `await` it directly.
  expect(await within(importOrReload(stale, reload))).toBe("pending");
  expect(reload).toHaveBeenCalledTimes(1);
});

test("a failure inside 30 s of the last reload rethrows and does not reload", async () => {
  const reload = mock(() => {});
  sessionStorage.setItem("portyx.chunkReload", String(Date.now() - 29_000));
  // Rethrow path: must settle. A regression that reloads would stay pending and fail here.
  expect(await within(importOrReload(stale, reload))).toBe("settled");
  expect(reload).not.toHaveBeenCalled();
});
