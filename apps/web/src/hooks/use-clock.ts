import { useEffect, useState } from "react";

/**
 * The current time, re-rendered once per minute (the clock shows no seconds).
 * Ticks are aligned to the minute boundary rather than a free-running 60s
 * interval, so the display flips exactly when the minute changes — and it costs
 * effectively nothing (one timer, no busy loop; see PLAN.md "performance").
 */
export function useClock(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    const msToNextMinute = 60_000 - (Date.now() % 60_000);
    const timeout = setTimeout(() => {
      setNow(new Date());
      interval = setInterval(() => setNow(new Date()), 60_000);
    }, msToNextMinute);

    return () => {
      clearTimeout(timeout);
      if (interval) clearInterval(interval);
    };
  }, []);

  return now;
}
