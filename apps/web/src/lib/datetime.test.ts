import { expect, test } from "bun:test";
import { formatClock, formatDate, greetingFor } from "./datetime";

// Local-time constructor (year, monthIndex, day, hours, minutes) — deterministic
// regardless of the machine timezone since both build and read use local time.
const at = (h: number, m = 0) => new Date(2026, 0, 1, h, m);

test("greetingFor buckets the day into morning / afternoon / evening", () => {
  expect(greetingFor(at(5))).toBe("Good morning");
  expect(greetingFor(at(11, 59))).toBe("Good morning");
  expect(greetingFor(at(12))).toBe("Good afternoon");
  expect(greetingFor(at(17, 59))).toBe("Good afternoon");
  expect(greetingFor(at(18))).toBe("Good evening");
  expect(greetingFor(at(23))).toBe("Good evening");
  expect(greetingFor(at(0))).toBe("Good evening");
  expect(greetingFor(at(4, 59))).toBe("Good evening");
});

test("formatClock zero-pads to 24-hour HH:MM", () => {
  expect(formatClock(at(9, 41))).toBe("09:41");
  expect(formatClock(at(0, 0))).toBe("00:00");
  expect(formatClock(at(23, 5))).toBe("23:05");
});

test("formatDate renders the uppercase `WEEKDAY · D MONTH YEAR` shape", () => {
  // 1 January 2026 is a Thursday.
  expect(formatDate(new Date(2026, 0, 1, 9, 41))).toBe("THURSDAY · 1 JANUARY 2026");
  // 29 June 2026 is a Monday.
  expect(formatDate(new Date(2026, 5, 29, 9, 41))).toBe("MONDAY · 29 JUNE 2026");
});
