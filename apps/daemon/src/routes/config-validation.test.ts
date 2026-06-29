import { expect, test } from "bun:test";
import { ValidationError, validateSettingsPatch } from "./config-validation";

test("accepts a valid partial patch and returns only the given fields", () => {
  const patch = validateSettingsPatch({ theme: "light", location: { label: "Berlin" } });
  expect(patch).toEqual({ theme: "light", location: { label: "Berlin" } });
});

test("accepts wallpaper: null", () => {
  expect(validateSettingsPatch({ wallpaper: null })).toEqual({ wallpaper: null });
});

test("rejects a non-object body", () => {
  expect(() => validateSettingsPatch(null)).toThrow(ValidationError);
  expect(() => validateSettingsPatch([])).toThrow(ValidationError);
  expect(() => validateSettingsPatch("nope")).toThrow(ValidationError);
});

test("rejects unknown top-level and nested fields", () => {
  expect(() => validateSettingsPatch({ nope: 1 })).toThrow(/unknown settings field: nope/);
  expect(() => validateSettingsPatch({ location: { zip: 1 } })).toThrow(/unknown location field/);
  expect(() => validateSettingsPatch({ intervals: { fast: 1 } })).toThrow(
    /unknown intervals field/,
  );
  expect(() => validateSettingsPatch({ gateway: { token: "x" } })).toThrow(/unknown gateway field/);
});

test("rejects an invalid theme", () => {
  expect(() => validateSettingsPatch({ theme: "blue" })).toThrow(/theme must be/);
});

test("rejects out-of-range coordinates", () => {
  expect(() => validateSettingsPatch({ location: { lat: 91 } })).toThrow(/lat must be/);
  expect(() => validateSettingsPatch({ location: { lon: -181 } })).toThrow(/lon must be/);
});

test("rejects a blank location label", () => {
  expect(() => validateSettingsPatch({ location: { label: "  " } })).toThrow(/label must be/);
});

test("rejects too-small intervals and non-finite numbers", () => {
  expect(() => validateSettingsPatch({ intervals: { services: 10 } })).toThrow(/>= 250ms/);
  expect(() => validateSettingsPatch({ intervals: { weather: Number.NaN } })).toThrow(
    /finite number/,
  );
});

test("rejects a non-URL gateway baseUrl", () => {
  expect(() => validateSettingsPatch({ gateway: { baseUrl: "not a url" } })).toThrow(/valid URL/);
  expect(validateSettingsPatch({ gateway: { baseUrl: "http://localhost:8787" } })).toEqual({
    gateway: { baseUrl: "http://localhost:8787" },
  });
});
