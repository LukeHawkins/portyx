import { expect, test } from "bun:test";
import { ValidationError } from "./config-validation";
import { validatePort, validateServiceCreate, validateServicePatch } from "./service-validation";

test("validatePort accepts in-range integers (incl. numeric strings from URL params)", () => {
  expect(validatePort(3000)).toBe(3000);
  expect(validatePort("8080")).toBe(8080);
  expect(validatePort(1)).toBe(1);
  expect(validatePort(65535)).toBe(65535);
});

test("validatePort rejects non-integers and out-of-range values", () => {
  for (const bad of [0, 70000, -1, 1.5, "abc", "", null, {}]) {
    expect(() => validatePort(bad)).toThrow(ValidationError);
  }
});

test("validateServiceCreate requires a port and trims an optional name", () => {
  expect(validateServiceCreate({ port: 3000 })).toEqual({ port: 3000 });
  expect(validateServiceCreate({ port: 3000, name: "  Dev  " })).toEqual({
    port: 3000,
    name: "Dev",
  });
});

test("validateServiceCreate rejects a missing port, empty name, and unknown fields", () => {
  expect(() => validateServiceCreate({})).toThrow(/port is required/);
  expect(() => validateServiceCreate({ port: 3000, name: "   " })).toThrow(/non-empty/);
  expect(() => validateServiceCreate({ port: 3000, pinned: true })).toThrow(
    /unknown service field/,
  );
  expect(() => validateServiceCreate("nope")).toThrow(/JSON object/);
});

test("validateServicePatch accepts name, group, or both; rejects unknown fields and empty body", () => {
  expect(validateServicePatch({ name: "  New  " })).toEqual({ name: "New" });
  expect(validateServicePatch({ name: null })).toEqual({ name: null });
  expect(validateServicePatch({ group: "Portyx" })).toEqual({ group: "Portyx" });
  expect(validateServicePatch({ group: null })).toEqual({ group: null });
  expect(validateServicePatch({ name: "Dev", group: "Portyx" })).toEqual({
    name: "Dev",
    group: "Portyx",
  });
  expect(() => validateServicePatch({ name: "" })).toThrow(/non-empty/);
  expect(() => validateServicePatch({ group: "" })).toThrow(/non-empty/);
  expect(() => validateServicePatch({})).toThrow(/at least one of/);
  expect(() => validateServicePatch({ name: "x", extra: 1 })).toThrow(/unknown service field/);
});

test("service name and group are capped at 200 characters", () => {
  const long = "x".repeat(201);
  expect(() => validateServiceCreate({ port: 3000, name: long })).toThrow(/at most 200/);
  expect(() => validateServiceCreate({ port: 3000, group: long })).toThrow(/at most 200/);
  expect(validateServiceCreate({ port: 3000, name: "x".repeat(200) }).name).toHaveLength(200);
});
