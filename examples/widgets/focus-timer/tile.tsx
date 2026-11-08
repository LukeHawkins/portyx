import { Button, useInterval, type WidgetProps } from "portyx";
import { useState } from "react";

// The focus time in minutes. Change it to make a longer or a shorter session.
const MINUTES = 25;

const TOTAL_MS = MINUTES * 60 * 1000;
const RADIUS = 52;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

type Phase = "idle" | "running" | "paused" | "done";

function clock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function Tile(_props: WidgetProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [left, setLeft] = useState(TOTAL_MS);
  // The end time is the truth while the timer runs. This keeps it exact when the tab sleeps.
  const [endAt, setEndAt] = useState(0);

  useInterval(() => {
    if (phase !== "running") return;
    const remaining = endAt - Date.now();
    if (remaining <= 0) {
      setLeft(0);
      setPhase("done");
    } else {
      setLeft(remaining);
    }
  }, 250);

  const start = () => {
    const from = phase === "paused" ? left : TOTAL_MS;
    setEndAt(Date.now() + from);
    setLeft(from);
    setPhase("running");
  };
  const pause = () => {
    setLeft(Math.max(0, endAt - Date.now()));
    setPhase("paused");
  };
  const reset = () => {
    setLeft(TOTAL_MS);
    setPhase("idle");
  };

  const progress = 1 - left / TOTAL_MS;
  const status =
    phase === "running"
      ? "Focus"
      : phase === "paused"
        ? "Paused"
        : phase === "done"
          ? "Done. Take a break."
          : `${MINUTES} minute session`;

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.75rem" }}>
      <div style={{ position: "relative", width: "8.5rem", height: "8.5rem" }}>
        <svg
          viewBox="0 0 120 120"
          role="img"
          aria-label={`${clock(left)} left`}
          style={{ width: "100%", height: "100%", display: "block", transform: "rotate(-90deg)" }}
        >
          <circle cx="60" cy="60" r={RADIUS} fill="none" stroke="var(--foreground)" strokeWidth="5" opacity={0.12} />
          <circle
            cx="60"
            cy="60"
            r={RADIUS}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - progress)}
            style={{ opacity: phase === "paused" ? 0.55 : 1, transition: "opacity 0.3s" }}
          />
        </svg>
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <span
            style={{
              fontFamily: "var(--font-display)",
              fontSize: "2.25rem",
              lineHeight: 1,
              color: "var(--foreground)",
              fontVariantNumeric: "tabular-nums lining-nums",
            }}
          >
            {clock(left)}
          </span>
        </div>
      </div>
      <div style={{ display: "flex", gap: "0.5rem" }}>
        {phase === "running" ? (
          <Button onClick={pause}>Pause</Button>
        ) : (
          <Button onClick={start}>
            {phase === "paused" ? "Resume" : phase === "done" ? "Again" : "Start"}
          </Button>
        )}
        <Button onClick={reset}>Reset</Button>
      </div>
      <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--muted-foreground)" }}>{status}</p>
    </div>
  );
}
