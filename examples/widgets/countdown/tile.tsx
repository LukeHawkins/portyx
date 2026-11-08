import { List, Muted, Stat, useNow, type WidgetProps } from "portyx";

// The date to count down to, as YYYY-MM-DD. Change this line.
// Also change "title" in widget.json to name the event.
const DATE = "2027-02-12";

const DAY_MS = 24 * 60 * 60 * 1000;

// Whole calendar days from today to the date. It does not depend on the time of day.
function daysUntil(date: string, now: Date): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(target.getTime())) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / DAY_MS);
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

export default function Tile(_props: WidgetProps) {
  // The day changes at midnight, so a check once a minute is enough.
  const now = useNow(60_000);
  const days = daysUntil(DATE, now);
  if (days === null) return <Muted>Set DATE at the top of tile.tsx. Use the form YYYY-MM-DD.</Muted>;

  const [y, mo, d] = DATE.split("-").map(Number);
  const target = new Date(y, mo - 1, d);
  const pretty = target.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  const weekday = target.toLocaleDateString(undefined, { weekday: "long" });

  if (days === 0) return <Stat label="Today" value="It is today" sub={pretty} />;
  if (days < 0) {
    return <Stat label="Passed" value={plural(-days, "day")} sub={`ago, on ${pretty}`} />;
  }

  const weeks = Math.floor(days / 7);
  return (
    <>
      <Stat label={days === 1 ? "Day to go" : "Days to go"} value={days} sub={pretty} />
      <List
        items={[
          { label: "Weeks and days", value: weeks > 0 ? `${weeks} w ${days % 7} d` : plural(days, "day") },
          { label: "Weekday", value: weekday },
        ]}
      />
    </>
  );
}
