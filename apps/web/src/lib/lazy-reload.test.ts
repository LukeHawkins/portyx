import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { importOrReload } from "./lazy-reload";

beforeEach(() => sessionStorage.clear());
afterEach(() => sessionStorage.clear());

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
  await expect(importOrReload(stale, reload)).rejects.toThrow("dynamically imported");
  expect(reload).toHaveBeenCalledTimes(1);
});
