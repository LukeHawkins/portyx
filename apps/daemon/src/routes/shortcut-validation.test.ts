import { expect, test } from "bun:test";
import { ValidationError } from "./config-validation";
import {
  checkPatchTarget,
  validateShortcutCreate,
  validateShortcutPatch,
} from "./shortcut-validation";

const base = { kind: "url", target: "https://example.com" };

test("icon must be si:<name> or lucide:<name>", () => {
  for (const icon of ["si:github", "lucide:arrow-up-right", "si:X1"]) {
    expect(validateShortcutCreate({ ...base, icon }).icon).toBe(icon);
    expect(validateShortcutPatch({ icon }).icon).toBe(icon);
  }
  for (const icon of ["javascript:alert(1)", "si:", "foo:bar", "si:a b", "si:a/b", "http://x"]) {
    expect(() => validateShortcutCreate({ ...base, icon })).toThrow(ValidationError);
    expect(() => validateShortcutPatch({ icon })).toThrow(ValidationError);
  }
  expect(validateShortcutPatch({ icon: null }).icon).toBeNull();
});

test("iconUrl must be http(s) on create and patch", () => {
  expect(validateShortcutCreate({ ...base, iconUrl: "https://x.test/i.png" }).iconUrl).toBe(
    "https://x.test/i.png",
  );
  expect(validateShortcutPatch({ iconUrl: "http://x.test/i.png" }).iconUrl).toBe(
    "http://x.test/i.png",
  );
  expect(validateShortcutPatch({ iconUrl: null }).iconUrl).toBeNull();
  for (const iconUrl of [
    "javascript:alert(1)",
    "data:image/png;base64,AA",
    "file:///etc/passwd",
    "nope",
    "//x.test/i.png",
  ]) {
    expect(() => validateShortcutCreate({ ...base, iconUrl })).toThrow(ValidationError);
    expect(() => validateShortcutPatch({ iconUrl })).toThrow(ValidationError);
  }
});

test("patch applies the create target rule", () => {
  expect(() => validateShortcutPatch({ kind: "url", target: "javascript:alert(1)" })).toThrow(
    ValidationError,
  );
  expect(() => validateShortcutPatch({ target: "data:text/html,<script>" })).toThrow(
    ValidationError,
  );
  expect(validateShortcutPatch({ kind: "url", target: "https://ok.test" }).target).toBe(
    "https://ok.test",
  );
  // Target alone: checked against the stored kind.
  expect(() =>
    checkPatchTarget({ target: "javascript:1" }, { kind: "url", target: "https://a.test" }),
  ).toThrow(ValidationError);
  expect(() =>
    checkPatchTarget({ target: "https://b.test" }, { kind: "url", target: "https://a.test" }),
  ).not.toThrow();
  // Kind change alone re-checks the stored target.
  expect(() => checkPatchTarget({ kind: "url" }, { kind: "app", target: "Safari" })).toThrow(
    ValidationError,
  );
  // Unrelated patch never fails on an odd stored target.
  expect(() => checkPatchTarget({ pinned: true }, { kind: "url", target: "weird" })).not.toThrow();
});
