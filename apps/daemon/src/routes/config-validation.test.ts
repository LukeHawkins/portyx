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

test("a blank location label means no location chosen yet; a non-string is rejected", () => {
  expect(validateSettingsPatch({ location: { label: "  " } }).location?.label).toBe("");
  expect(() => validateSettingsPatch({ location: { label: 5 } })).toThrow(/label must be/);
});

test("rejects below-floor, above-ceiling, and non-finite intervals", () => {
  // Below the 1s floor (would scan many times a second forever).
  expect(() => validateSettingsPatch({ intervals: { services: 250 } })).toThrow(/between/);
  // Above the hot-loop ceiling (5 min).
  expect(() => validateSettingsPatch({ intervals: { nowPlaying: 600_000 } })).toThrow(/between/);
  // Above the weather ceiling (6 h).
  expect(() => validateSettingsPatch({ intervals: { weather: 25_000_000 } })).toThrow(/between/);
  expect(() => validateSettingsPatch({ intervals: { weather: Number.NaN } })).toThrow(
    /finite number/,
  );
});

test("accepts in-range intervals, including weather slower than the hot loops", () => {
  expect(
    validateSettingsPatch({
      intervals: { services: 5_000, nowPlaying: 2_000, weather: 3_600_000 },
    }),
  ).toEqual({ intervals: { services: 5_000, nowPlaying: 2_000, weather: 3_600_000 } });
});

test("rejects a non-URL gateway baseUrl", () => {
  expect(() => validateSettingsPatch({ gateway: { baseUrl: "not a url" } })).toThrow(/valid URL/);
  expect(validateSettingsPatch({ gateway: { baseUrl: "http://localhost:8787" } })).toEqual({
    gateway: { baseUrl: "http://localhost:8787" },
  });
  expect(validateSettingsPatch({ gateway: { baseUrl: "https://gw.example" } })).toEqual({
    gateway: { baseUrl: "https://gw.example" },
  });
});

test("rejects a non-http(s) gateway baseUrl scheme", () => {
  expect(() => validateSettingsPatch({ gateway: { baseUrl: "file:///etc/passwd" } })).toThrow(
    /http or https/,
  );
  expect(() => validateSettingsPatch({ gateway: { baseUrl: "javascript:alert(1)" } })).toThrow(
    /http or https/,
  );
});

test("accepts the backup/UI settings", () => {
  expect(
    validateSettingsPatch({
      showShortcutLabels: false,
      showClockSweep: true,
      accentColor: { accent: "oklch(0.7 0.1 200)", fg: "#fff" },
      backupDir: "/Users/x/Cloud/portyx",
    }),
  ).toEqual({
    showShortcutLabels: false,
    showClockSweep: true,
    accentColor: { accent: "oklch(0.7 0.1 200)", fg: "#fff" },
    backupDir: "/Users/x/Cloud/portyx",
  });
  expect(validateSettingsPatch({ accentColor: null, backupDir: null })).toEqual({
    accentColor: null,
    backupDir: null,
  });
});

test("rejects bad backup/UI settings", () => {
  expect(() => validateSettingsPatch({ showShortcutLabels: "yes" })).toThrow(ValidationError);
  expect(() => validateSettingsPatch({ showClockSweep: 1 })).toThrow(ValidationError);
  expect(() => validateSettingsPatch({ accentColor: { accent: "", fg: "#fff" } })).toThrow(
    /accent/,
  );
  expect(() => validateSettingsPatch({ accentColor: { accent: "#fff" } })).toThrow(/fg/);
  expect(() =>
    validateSettingsPatch({ accentColor: { accent: `#${"f".repeat(64)}`, fg: "#fff" } }),
  ).toThrow(ValidationError);
  expect(() =>
    validateSettingsPatch({ accentColor: { accent: "#fff", fg: "#000", z: 1 } }),
  ).toThrow(/unknown accentColor/);
  expect(() => validateSettingsPatch({ backupDir: "relative/dir" })).toThrow(/backupDir/);
  expect(() => validateSettingsPatch({ backupDir: "" })).toThrow(/backupDir/);
  expect(() => validateSettingsPatch({ backupDir: "/a/../b" })).toThrow(/backupDir/);
  expect(() => validateSettingsPatch({ backupDir: "/a/.." })).toThrow(/backupDir/);
  // A dotted name is fine; only a ".." segment is refused.
  expect(validateSettingsPatch({ backupDir: "/a/..b/c.." })).toEqual({ backupDir: "/a/..b/c.." });
  expect(() => validateSettingsPatch({ backupDir: "/a\0b" })).toThrow(/backupDir/);
  expect(() => validateSettingsPatch({ backupDir: `/${"a".repeat(1024)}` })).toThrow(/backupDir/);
  expect(() => validateSettingsPatch({ backupDir: 5 })).toThrow(/backupDir/);
});

test("validateSettingsPatch accepts a boolean searchHistory only", () => {
  expect(validateSettingsPatch({ searchHistory: false })).toEqual({ searchHistory: false });
  for (const bad of ["false", 0, null, undefined]) {
    expect(() => validateSettingsPatch({ searchHistory: bad })).toThrow();
  }
});

test("accepts a valid background patch and merges nothing it was not given", () => {
  expect(validateSettingsPatch({ background: { mode: "color", color: "#0A1b2C" } })).toEqual({
    background: { mode: "color", color: "#0A1b2C" },
  });
  expect(validateSettingsPatch({ background: { gradient: "aurora" } })).toEqual({
    background: { gradient: "aurora" },
  });
});

test("rejects a bad background mode, gradient, colour or field", () => {
  expect(() => validateSettingsPatch({ background: { mode: "video" } })).toThrow(ValidationError);
  expect(() => validateSettingsPatch({ background: { gradient: "nope" } })).toThrow(
    ValidationError,
  );
  for (const color of ["red", "#fff", "#12345g", "#1234567", "112233", 5]) {
    expect(() => validateSettingsPatch({ background: { color } })).toThrow(ValidationError);
  }
  expect(() => validateSettingsPatch({ background: { extra: 1 } })).toThrow(/unknown background/);
  expect(() => validateSettingsPatch({ background: "x" })).toThrow(ValidationError);
});

test("wallpapersDir accepts null and an absolute path", () => {
  expect(validateSettingsPatch({ wallpapersDir: null })).toEqual({ wallpapersDir: null });
  expect(validateSettingsPatch({ wallpapersDir: "/Users/me/Pictures" })).toEqual({
    wallpapersDir: "/Users/me/Pictures",
  });
  expect(validateSettingsPatch({ wallpapersDir: `/${"a".repeat(1023)}` })).toBeDefined();
});

test("wallpapersDir rejects relative, NUL, empty, too long and non-string values", () => {
  for (const bad of ["relative/dir", "~/Pictures", "", "/a\0b", `/${"a".repeat(1024)}`, 5]) {
    expect(() => validateSettingsPatch({ wallpapersDir: bad })).toThrow(ValidationError);
  }
});

test("backupDir and wallpapersDir share one rule, including no .. segment", () => {
  for (const key of ["backupDir", "wallpapersDir"]) {
    expect(() => validateSettingsPatch({ [key]: "/a/../b" })).toThrow(ValidationError);
    expect(() => validateSettingsPatch({ [key]: "/a/b..c" })).not.toThrow();
  }
});

test("validateSettingsPatch accepts a valid tabPriority (empty too) and rejects the rest", () => {
  expect(validateSettingsPatch({ tabPriority: ["todos", "search"] })).toEqual({
    tabPriority: ["todos", "search"],
  });
  expect(validateSettingsPatch({ tabPriority: [] })).toEqual({ tabPriority: [] });
  for (const bad of [["search", "search"], ["nope"], "search", null, [1]]) {
    expect(() => validateSettingsPatch({ tabPriority: bad })).toThrow(ValidationError);
  }
});

test("accentColor accepts hex, rgb(), rgba(), hsl() and oklch() colours", () => {
  for (const c of [
    "#fff",
    "#a1b2c3",
    "#a1b2c3d4",
    "rgb(1, 2, 3)",
    "rgba(1 2 3 / 50%)",
    "hsl(120 50% 50%)",
    "oklch(0.7 0.1 200)",
  ]) {
    expect(validateSettingsPatch({ accentColor: { accent: c, fg: "#fff" } })).toEqual({
      accentColor: { accent: c, fg: "#fff" },
    });
  }
});

test("accentColor rejects url(), other functions, and non-colours", () => {
  for (const c of [
    "url(https://evil.example/x.png)",
    "url(//evil.example)",
    "var(--x)",
    "calc(1px)",
    "image-set(red)",
    "rgb(var(--x))",
    "red; background: url(x)",
    "expression(1)",
    "#ff",
  ]) {
    expect(() => validateSettingsPatch({ accentColor: { accent: c, fg: "#fff" } })).toThrow(
      /CSS colour/,
    );
    expect(() => validateSettingsPatch({ accentColor: { accent: "#fff", fg: c } })).toThrow(
      /CSS colour/,
    );
  }
});

test("the weather interval has a 60 s minimum", () => {
  expect(() => validateSettingsPatch({ intervals: { weather: 59_999 } })).toThrow(/between/);
  expect(validateSettingsPatch({ intervals: { weather: 60_000 } })).toEqual({
    intervals: { weather: 60_000 },
  });
});
