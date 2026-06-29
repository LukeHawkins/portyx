/**
 * Pure date/time formatting for the clock tile. No locale dependence — the
 * weekday/month names and casing are fixed to match the mockup exactly
 * (`FRIDAY · 29 JUNE 2026`), so the output is deterministic and testable.
 */

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** Time-of-day greeting: morning (05–11), afternoon (12–17), evening otherwise. */
export function greetingFor(date: Date): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 18) return "Good afternoon";
  return "Good evening";
}

/** 24-hour, zero-padded `HH:MM` (the big clock and the `LOCAL · …` label). */
export function formatClock(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

/** Full date as `FRIDAY · 29 JUNE 2026`. */
export function formatDate(date: Date): string {
  const weekday = WEEKDAYS[date.getDay()].toUpperCase();
  const month = MONTHS[date.getMonth()].toUpperCase();
  return `${weekday} · ${date.getDate()} ${month} ${date.getFullYear()}`;
}
