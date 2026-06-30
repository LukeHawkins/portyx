import { expect, test } from "bun:test";
import { parseCreatedId, parseReminderList } from "./reminders";

test("parseReminderList parses a well-formed list", () => {
  const stdout = JSON.stringify([
    { id: "x-apple-reminder://a", title: "Buy milk", completed: false },
    { id: "x-apple-reminder://b", title: "Call dentist", completed: true },
  ]);
  expect(parseReminderList(stdout)).toEqual([
    { id: "x-apple-reminder://a", title: "Buy milk", completed: false },
    { id: "x-apple-reminder://b", title: "Call dentist", completed: true },
  ]);
});

test("parseReminderList returns [] for empty, blank, garbage, or non-array output", () => {
  expect(parseReminderList("")).toEqual([]);
  expect(parseReminderList("   \n ")).toEqual([]);
  expect(parseReminderList("not json")).toEqual([]);
  expect(parseReminderList(JSON.stringify({ id: "x" }))).toEqual([]);
  expect(parseReminderList(JSON.stringify(null))).toEqual([]);
});

test("parseReminderList drops malformed elements but keeps the good ones", () => {
  const stdout = JSON.stringify([
    { id: "x-apple-reminder://a", title: "keep", completed: false },
    null,
    "nope",
    { id: "", title: "blank id" }, // empty id dropped
    { id: "x-apple-reminder://c", title: 42 }, // non-string title dropped
    { title: "no id" }, // missing id dropped
    { id: "x-apple-reminder://d", title: "no completed field" }, // completed → false
  ]);
  expect(parseReminderList(stdout)).toEqual([
    { id: "x-apple-reminder://a", title: "keep", completed: false },
    { id: "x-apple-reminder://d", title: "no completed field", completed: false },
  ]);
});

test("parseReminderList coerces a non-boolean completed to false", () => {
  const stdout = JSON.stringify([{ id: "x-apple-reminder://a", title: "t", completed: "true" }]);
  expect(parseReminderList(stdout)[0]?.completed).toBe(false);
});

test("parseCreatedId extracts the new id", () => {
  expect(parseCreatedId(JSON.stringify({ id: "x-apple-reminder://new" }))).toBe(
    "x-apple-reminder://new",
  );
});

test("parseCreatedId returns null for empty, garbage, or a missing/blank id", () => {
  expect(parseCreatedId("")).toBeNull();
  expect(parseCreatedId("not json")).toBeNull();
  expect(parseCreatedId(JSON.stringify({}))).toBeNull();
  expect(parseCreatedId(JSON.stringify({ id: "" }))).toBeNull();
  expect(parseCreatedId(JSON.stringify({ id: 5 }))).toBeNull();
});
