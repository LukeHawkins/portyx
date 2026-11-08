import { useEffect, useState } from "react";

/**
 * Call `callback` once, in a task AFTER the first contentful paint of the page (or after the first
 * animation frame where the browser reports no paint timing). Returns a function that cancels it.
 * A page that never paints (a hidden tab) never calls it.
 */
export function whenFirstPainted(callback: () => void): () => void {
  let done = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame: number | undefined;
  let observer: PerformanceObserver | undefined;

  const fire = () => {
    if (done) return;
    done = true;
    observer?.disconnect();
    callback();
  };
  // A timer task runs after the frame that painted, not inside it.
  const afterPaint = () => {
    observer?.disconnect();
    timer ??= setTimeout(fire, 0);
  };

  const painted = (names: PerformanceEntryList) =>
    names.some((e) => e.name === "first-contentful-paint");
  const supportsPaint =
    typeof PerformanceObserver !== "undefined" &&
    PerformanceObserver.supportedEntryTypes?.includes("paint") === true;
  if (supportsPaint) {
    if (painted(performance.getEntriesByType("paint"))) afterPaint();
    else {
      observer = new PerformanceObserver((list) => {
        if (painted(list.getEntries())) afterPaint();
      });
      observer.observe({ type: "paint", buffered: true });
    }
  } else if (typeof requestAnimationFrame === "function") {
    frame = requestAnimationFrame(afterPaint);
  } else {
    afterPaint();
  }

  return () => {
    done = true;
    observer?.disconnect();
    if (timer !== undefined) clearTimeout(timer);
    if (frame !== undefined && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(frame);
    }
  };
}

/** False until the page has painted for the first time, then true. For work that can wait. */
export function useAfterFirstPaint(): boolean {
  const [painted, setPainted] = useState(false);
  useEffect(() => whenFirstPainted(() => setPainted(true)), []);
  return painted;
}
