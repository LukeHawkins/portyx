import { useClock } from "@web/hooks/use-clock";
import { formatClock, formatDate, greetingFor } from "@web/lib/datetime";

/** Whose dashboard this is — the greeting is personal by design (DESIGN.md §7). */
const NAME = "Luke";

/**
 * The centrepiece: a `LOCAL · HH:MM` micro-label, a warm time-of-day greeting,
 * the oversized serif clock (the calm anchor), and the full date. Live, ticking
 * once a minute. The search field sits beneath it in the same tile (item 4).
 */
export function ClockTile() {
  const now = useClock();
  const clock = formatClock(now);

  return (
    <div className="flex flex-1 flex-col">
      <span className="font-medium text-[0.7rem] text-muted-foreground uppercase tracking-[0.2em] tabular-nums">
        Local · {clock}
      </span>

      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
        <p className="text-foreground/65 text-lg tracking-tight">
          {greetingFor(now)}, {NAME}
        </p>
        <time
          dateTime={now.toISOString()}
          className="font-display text-[clamp(4.5rem,11vw,8.5rem)] text-foreground leading-[0.9] tracking-tight tabular-nums"
        >
          {clock}
        </time>
        <p className="font-medium text-[0.72rem] text-muted-foreground uppercase tracking-[0.28em]">
          {formatDate(now)}
        </p>
      </div>
    </div>
  );
}
