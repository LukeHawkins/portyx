import { expect, test } from "bun:test";
import { ValidationError } from "./config-validation";
import { validatePort, validateServiceCreate, validateServiceRename } from "./service-validation";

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

test("validateServiceRename accepts a name or null, rejects empties and unknown fields", () => {
  expect(validateServiceRename({ name: "  New  " })).toBe("New");
  expect(validateServiceRename({ name: null })).toBeNull();
  expect(() => validateServiceRename({ name: "" })).toThrow(/non-empty/);
  expect(() => validateServiceRename({})).toThrow(/'name' field/);
  expect(() => validateServiceRename({ name: "x", extra: 1 })).toThrow(/unknown service field/);
});
