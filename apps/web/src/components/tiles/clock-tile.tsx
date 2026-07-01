import { useClock } from "@web/hooks/use-clock";
import { fetchConfig } from "@web/lib/api";
import { formatClock, formatDate, greetingFor } from "@web/lib/datetime";
import { useUiStore } from "@web/store/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

const TWO_PI = Math.PI * 2;

/**
 * Returns the point where a ray from (50,50) at `angle` (clockwise from 12)
 * hits the boundary of the 100×100 viewBox square, pulled `inset` units inward.
 * With preserveAspectRatio="none" the viewBox stretches to the card's actual
 * dimensions, so these square-perimeter points map to the real card boundary.
 */
function perimeterPt(angle: number, inset = 0): [number, number] {
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  // Distance along the ray to each pair of walls
  const tx = Math.abs(s) > 1e-9 ? 50 / Math.abs(s) : Infinity;
  const ty = Math.abs(c) > 1e-9 ? 50 / Math.abs(c) : Infinity;
  const t = Math.min(tx, ty) - inset;
  // SVG: y increases downward, so up = -cos(angle)
  return [50 + s * t, 50 - c * t];
}

// 60 tick positions precomputed once — 12 major (at 5-min intervals) + 48 minor.
// Outer point sits on the perimeter; inner point is inset from it.
const TICKS = Array.from({ length: 60 }, (_, i) => {
  const a = (i / 60) * TWO_PI;
  const major = i % 5 === 0;
  const [ox, oy] = perimeterPt(a, 0);
  const [ix, iy] = perimeterPt(a, major ? 5 : 2);
  return { ox, oy, ix, iy, major };
});

/** Current elapsed seconds (0–60) from the real clock, sub-millisecond precision. */
function nowSeconds(): number {
  const n = new Date();
  return n.getSeconds() + n.getMilliseconds() / 1000;
}

/**
 * Ambient clock sweep: 60 minute-tick marks around the card's rectangular
 * boundary (12 subtle 5-min markers + 48 near-invisible 1-min markers), plus
 * a blurred second-hand glow that traces the card edge (DESIGN.md §6).
 *
 * Two SVG layers with preserveAspectRatio="none" so marks and hand warp to
 * match the card's actual shape. The hand moves via a ~10 fps timer with direct
 * DOM mutation (transform only) — no React re-renders, and stopped entirely
 * while the tab is hidden. 10 fps is ample for an ambient glow and a fraction of
 * a 60 fps rAF loop's cost on an always-on tab.
 */
export function ClockSweep() {
  const show = useUiStore((s) => s.showClockSweep);
  const isDark = useUiStore((s) => s.theme) === "dark";
  const handRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = handRef.current;
    if (!el || !show) return;
    // The wrapper div (absolute inset-0) is the containing block for `width: 100%`.
    const wrapper = el.parentElement;
    if (!wrapper) return;

    let W = wrapper.offsetWidth || 1;
    let H = wrapper.offsetHeight || 1;

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) {
        W = rect.width;
        H = rect.height;
      }
    });
    ro.observe(wrapper);

    // Position the hand for the current second.
    const draw = () => {
      const angle = (nowSeconds() / 60) * TWO_PI;
      const s = Math.sin(angle);
      const c = Math.cos(angle);
      // Distance from centre to the rectangular perimeter at this angle (CSS px).
      const tx = Math.abs(s) > 1e-9 ? W / 2 / Math.abs(s) : Infinity;
      const ty = Math.abs(c) > 1e-9 ? H / 2 / Math.abs(c) : Infinity;
      const t = Math.min(tx, ty);
      // rotate() maps 0° → 12-o'clock by offsetting −90° from the div's natural
      // right-pointing orientation. scaleX shrinks width:100% to exactly t px.
      // Only `transform` changes → compositor-only, no repaint, no residue.
      el.style.transform = `rotate(${(angle * 180) / Math.PI - 90}deg) scaleX(${t / W})`;
    };

    // ~10 fps via a timer, not a 60 fps rAF loop: ample for an ambient glow and a
    // fraction of the cost on an always-on tab. Stopped entirely while hidden.
    let timer: ReturnType<typeof setInterval> | undefined;
    const startLoop = () => {
      if (timer !== undefined) return;
      draw();
      timer = setInterval(draw, 100);
    };
    const stopLoop = () => {
      if (timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
      }
    };
    const onVisibility = () => (document.hidden ? stopLoop() : startLoop());

    document.addEventListener("visibilitychange", onVisibility);
    if (!document.hidden) startLoop();
    return () => {
      stopLoop();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [show]);

  if (!show) return null;

  return (
    <div
      className="absolute inset-0 overflow-hidden rounded-lg pointer-events-none"
      aria-hidden="true"
    >
      {/* Tick ring — static SVG, no blur */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full"
      >
        {TICKS.map(({ ox, oy, ix, iy, major }, i) => (
          <line
            key={i}
            x1={ox} y1={oy} x2={ix} y2={iy}
            stroke={isDark ? "white" : "black"}
            strokeOpacity={major ? (isDark ? 0.38 : 0.28) : (isDark ? 0.13 : 0.09)}
            strokeWidth={major ? 1 : 0.5}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>

      {/*
        The hand: a 2px horizontal div that rotates + scales via CSS transform.
        CSS filter:blur() can spread beyond the element into the card interior,
        unlike canvas which clips blur at the bitmap edge — so the glow is full
        and soft. The parent overflow:hidden contains it at the card boundary.
        Only `transform` updates each frame, so there's no repaint and no residue.
      */}
      <div
        ref={handRef}
        className="absolute pointer-events-none"
        style={{
          top: "50%",
          left: "50%",
          width: "100%",
          height: "2px",
          marginTop: "-1px",
          transformOrigin: "0 50%",
          background: isDark
            ? "linear-gradient(to right, transparent 0%, transparent 45%, rgba(255,255,255,0.55) 75%, rgba(255,255,255,0.92) 100%)"
            : "linear-gradient(to right, transparent 0%, transparent 45%, rgba(0,0,0,0.30) 75%, rgba(0,0,0,0.55) 100%)",
          filter: "blur(14px)",
          willChange: "transform",
        }}
      />
    </div>
  );
}

/**
 * The centrepiece: a `LOCAL · HH:MM` micro-label, a warm time-of-day greeting,
 * the oversized serif clock (the calm anchor), and the full date. Live, ticking
 * once a minute. The search field sits beneath it in the same tile (item 4).
 */
export function ClockTile() {
  const now = useClock();
  const clock = formatClock(now);
  const { data: config } = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  const displayName = config?.settings.displayName;

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
        <p className="clock-greeting text-foreground/65 text-lg tracking-tight">
          {greetingFor(now)}{displayName ? `, ${displayName}` : ""}
        </p>
        <time
          dateTime={now.toISOString()}
          className="clock-time font-display text-[clamp(4.5rem,11vw,8.5rem)] text-foreground leading-[0.9] tracking-tight tabular-nums"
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
