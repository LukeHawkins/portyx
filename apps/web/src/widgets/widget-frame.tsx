import { WIDGET_FRAME_SANDBOX } from "@shared";
import { cn } from "@web/lib/utils";
import { registerFrame } from "@web/widgets/host-bridge";
import { useLayoutEffect, useRef, useState } from "react";

/** A frame that has not posted `ready` after this long is reported as not started. */
const START_TIMEOUT_MS = 10_000;

/**
 * Height of an added widget's frame before its first `resize`. Not zero: a frame of no size can be
 * throttled by the browser, and it would then never report its content.
 */
const INITIAL_HEIGHT = 48;

/**
 * The most a replacing widget's content makes its cell grow. A taller widget scrolls inside its
 * tile, so one huge height cannot push the rest of the dashboard off the screen.
 */
const FILL_MAX_GROWTH = "40dvh";

/**
 * One widget in its sandboxed frame. `sandbox="allow-scripts"` and nothing else: no
 * `allow-same-origin` (the frame keeps an opaque origin, so it cannot read the page, its storage
 * or the local API), no popups, no forms, no top navigation. The frame loads `frameUrl`, and the
 * host bridge (`host-bridge.ts`) serves its messages.
 *
 * `fill`: the frame fills its cell (a widget that replaces a built-in tile). It is also at least as
 * tall as the content the widget reports (up to `FILL_MAX_GROWTH`), so a cell with an auto height
 * grows to fit it instead of clipping it. A cell that is taller keeps filling. Otherwise the frame
 * is as tall as the content the widget reports, and the tile caps it.
 */
export function WidgetFrame({
  id,
  title,
  frameUrl,
  fill,
  onProblem,
}: {
  id: string;
  title: string;
  frameUrl: string;
  fill: boolean;
  /** Called with a plain sentence when the frame does not start, and with null when it does. */
  onProblem: (message: string | null) => void;
}) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const names = useRef({ id, title });
  names.current = { id, title };
  const problem = useRef(onProblem);
  problem.current = onProblem;
  const [height, setHeight] = useState(INITIAL_HEIGHT);
  const [shown, setShown] = useState(false);
  const bridge = useRef<ReturnType<typeof registerFrame> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Registered before the frame loads, so its first `ready` is never missed.
  useLayoutEffect(() => {
    const el = iframe.current;
    if (!el) return;
    const registered = registerFrame({
      iframe: el,
      id: () => names.current.id,
      title: () => names.current.title,
      onResize: (h) => {
        setHeight(h);
        setShown(true);
      },
      onLoadStart: () => {
        // Start the wait again: a late `ready` of the old document may have cleared it. The new
        // document's first `resize` (sent after `init`) clears it.
        if (timer.current !== null) clearTimeout(timer.current);
        timer.current = setTimeout(
          () => problem.current("The widget did not start. Check tile.tsx for an error."),
          START_TIMEOUT_MS,
        );
      },
      onReady: () => {
        if (timer.current !== null) clearTimeout(timer.current);
        timer.current = null;
        problem.current(null);
      },
    });
    bridge.current = registered;
    return () => {
      registered.unregister();
      bridge.current = null;
    };
  }, []);

  // Each new document (the first load, or a changed `frameUrl`) must start within the limit.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new `frameUrl` restarts the wait
  useLayoutEffect(() => {
    bridge.current?.newDocument();
    timer.current = setTimeout(
      () => problem.current("The widget did not start. Check tile.tsx for an error."),
      START_TIMEOUT_MS,
    );
    return () => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [frameUrl]);

  return (
    <div className={cn("relative flex min-h-0 flex-col", fill ? "flex-1" : "flex-none")}>
      <iframe
        ref={iframe}
        src={frameUrl}
        sandbox={WIDGET_FRAME_SANDBOX}
        title={title}
        referrerPolicy="no-referrer"
        onLoad={() => bridge.current?.loaded()}
        className={cn(
          "block w-full border-0 bg-transparent transition-opacity duration-150",
          fill ? "min-h-0 flex-1" : "flex-none",
          shown ? "opacity-100" : "opacity-0",
        )}
        style={fill ? { minHeight: `min(${height}px, ${FILL_MAX_GROWTH})` } : { height }}
      />
      {!shown && (
        <p className="pointer-events-none absolute inset-x-0 top-0 text-muted-foreground/70 text-sm">
          Loading…
        </p>
      )}
    </div>
  );
}
