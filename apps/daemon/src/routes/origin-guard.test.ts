import { expect, test } from "bun:test";
import { DEV_WEB_ORIGIN, isAllowedOrigin } from "./origin-guard";

const url = "http://127.0.0.1:37292/api/system/choose-folder";

test("a missing Origin passes", () => {
  expect(isAllowedOrigin(undefined, url)).toBe(true);
});

test("the dev web origin and the request's own origin pass", () => {
  expect(isAllowedOrigin(DEV_WEB_ORIGIN, url)).toBe(true);
  expect(isAllowedOrigin("http://127.0.0.1:37292", url)).toBe(true);
});

test("any other Origin is refused, including null and look-alikes", () => {
  expect(isAllowedOrigin("https://evil.example", url)).toBe(false);
  expect(isAllowedOrigin("null", url)).toBe(false);
  expect(isAllowedOrigin("http://127.0.0.1:9999", url)).toBe(false);
  expect(isAllowedOrigin("http://localhost:37293.evil.example", url)).toBe(false);
});
