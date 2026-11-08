import type { FetchJsonOptions, FetchJsonResult } from "@shared/widgets";
import {
  Children,
  Component,
  type CSSProperties,
  cloneElement,
  createContext,
  createElement,
  createRef,
  Fragment,
  forwardRef,
  isValidElement,
  memo,
  PureComponent,
  type ReactNode,
  StrictMode,
  startTransition,
  useCallback,
  useContext,
  useDebugValue,
  useDeferredValue,
  useEffect,
  useId,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  version,
} from "react";
import { jsx, jsxs } from "react/jsx-runtime";
import { isHidden, onVisibility, requestFetch, sendToHost } from "./frame-bridge";

/**
 * The widget kit: what a user widget (`<rice>/widgets/<id>/tile.tsx`) may import from "portyx",
 * "react" and "react/jsx-runtime". It runs INSIDE the sandboxed widget frame, in the runtime bundle
 * (`runtime.tsx`). The runtime build maps "react" to preact/compat, so the frame carries a small
 * React-compatible library, not React. The compiled widget reads all of this from
 * `window.__portyxKit`, so it bundles no second copy.
 *
 * A frame has no stylesheet of the page, so every component styles itself with inline styles that
 * read the theme tokens (`var(--foreground)`, ...) the page sends. Inline styles set through the
 * CSSOM are allowed by the frame CSP, which has no style hash for them.
 *
 * The public part (everything except React and the jsx runtime) is declared in
 * `packages/shared/src/widget-kit-dts.ts`. Keep both in step: `kit.test.tsx` fails when they differ.
 */

/** The props every widget component gets. A widget renders the tile BODY only. */
export interface WidgetProps {
  id: string;
  title: string;
}

const MIN_EVERY_SECONDS = 15;

/** After a failed refresh the wait doubles each time, up to this many milliseconds. */
const MAX_BACKOFF_MS = 5 * 60 * 1000;

/** The same text colours the dashboard tiles use, from the theme tokens. */
const MUTED = "var(--muted-foreground)";
const SOFT = "color-mix(in oklab, var(--foreground) 90%, transparent)";

/** The one text size of the dashboard body: 0.875rem with a 1.25rem line. */
const SMALL: CSSProperties = { fontSize: "0.875rem", lineHeight: "1.4286" };

/** The keyboard focus ring of the dashboard buttons, from the theme tokens. */
const FOCUS_RING = "0 0 0 2px var(--background), 0 0 0 4px var(--foreground)";

/** Big value with a small label above and an optional line below. */
export function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string | number;
  sub?: string;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
      <span
        style={{
          fontSize: "0.7rem",
          lineHeight: "1.5",
          fontWeight: 500,
          color: MUTED,
          textTransform: "uppercase",
          letterSpacing: "0.2em",
        }}
      >
        {label}
      </span>
      <span
        style={{
          fontFamily: "var(--font-display)",
          fontSize: "2.25rem",
          lineHeight: 1,
          fontVariantNumeric: "lining-nums",
          color: "var(--foreground)",
        }}
      >
        {value}
      </span>
      {sub !== undefined && <span style={{ ...SMALL, color: MUTED }}>{sub}</span>}
    </div>
  );
}

/** True for an absolute http or https URL: the only links a widget list may open. */
function isWebUrl(href: string): boolean {
  try {
    const { protocol } = new URL(href);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/** Keyboard-only focus: true for a focus that should show the ring. */
const focusVisible = (el: Element): boolean => {
  try {
    return el.matches(":focus-visible");
  } catch {
    return true;
  }
};

function rowStyle(last: boolean): CSSProperties {
  return {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: "0.75rem",
    padding: "0.5rem 0",
    borderBottom: last ? "0" : "1px solid var(--border)",
  };
}

/** A list row that opens an http(s) address: the frame cannot open a tab, so it asks the page. */
function LinkRow({ href, last, children }: { href: string; last: boolean; children: ReactNode }) {
  const [ring, setRing] = useState(false);
  return (
    <a
      href={href}
      rel="noopener noreferrer"
      onClick={(e) => {
        e.preventDefault();
        sendToHost({ type: "open", url: href });
      }}
      onFocus={(e) => setRing(focusVisible(e.currentTarget))}
      onBlur={() => setRing(false)}
      style={{
        ...rowStyle(last),
        color: "inherit",
        textDecoration: "none",
        cursor: "pointer",
        outline: "none",
        borderRadius: "calc(var(--radius) - 8px)",
        boxShadow: ring ? FOCUS_RING : "none",
      }}
    >
      {children}
    </a>
  );
}

/** Rows of a label and an optional value. A row with an http(s) `href` opens it in a new tab. */
export function List({ items }: { items: { label: string; value?: string; href?: string }[] }) {
  return (
    <ul
      style={{
        display: "flex",
        flexDirection: "column",
        margin: 0,
        padding: 0,
        listStyle: "none",
      }}
    >
      {items.map((item, i) => {
        const last = i === items.length - 1;
        const inner = (
          <>
            <span
              style={{
                ...SMALL,
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                color: SOFT,
              }}
            >
              {item.label}
            </span>
            {item.value !== undefined && (
              <span
                style={{
                  ...SMALL,
                  flexShrink: 0,
                  color: MUTED,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {item.value}
              </span>
            )}
          </>
        );
        return (
          // The list is static between renders, so the index is a stable key.
          // biome-ignore lint/suspicious/noArrayIndexKey: rows have no id
          <li key={i} style={{ display: "block" }}>
            {item.href !== undefined && isWebUrl(item.href) ? (
              <LinkRow href={item.href} last={last}>
                {inner}
              </LinkRow>
            ) : (
              <div style={rowStyle(last)}>{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A neutral bordered button, the same look as the buttons in Settings. */
export function Button({ onClick, children }: { onClick: () => void; children?: ReactNode }) {
  const [hover, setHover] = useState(false);
  const [ring, setRing] = useState(false);
  return (
    <button
      type="button"
      onClick={() => onClick()}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={(e) => setRing(focusVisible(e.currentTarget))}
      onBlur={() => setRing(false)}
      style={{
        alignSelf: "flex-start",
        cursor: "pointer",
        outline: "none",
        font: "inherit",
        fontSize: "0.875rem",
        lineHeight: "1.4286",
        fontWeight: 500,
        color: "var(--foreground)",
        padding: "0.375rem 0.75rem",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius)",
        backgroundColor: `color-mix(in oklab, var(--foreground) ${hover ? 8 : 4}%, transparent)`,
        boxShadow: ring ? FOCUS_RING : "none",
        transition: "background-color 150ms",
      }}
    >
      {children}
    </button>
  );
}

/** Small muted text for notes, hints and empty states. */
export function Muted({ children }: { children?: ReactNode }) {
  return <p style={{ ...SMALL, margin: 0, color: MUTED }}>{children}</p>;
}

/**
 * Run `fn` every `ms` milliseconds while mounted. `fn` may change between renders. The timer stops
 * while the tab is hidden (the page tells the frame). When the tab shows again, `fn` runs once at
 * once if the last run is older than `ms`.
 */
export function useInterval(fn: () => void, ms: number): void {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    if (!Number.isFinite(ms) || ms <= 0) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    let lastRun = Date.now();
    const tick = () => {
      lastRun = Date.now();
      latest.current();
    };
    const start = () => {
      if (timer === null) timer = setInterval(tick, ms);
    };
    const stop = () => {
      if (timer === null) return;
      clearInterval(timer);
      timer = null;
    };
    const onChange = () => {
      if (isHidden()) return stop();
      if (timer !== null) return;
      if (Date.now() - lastRun >= ms) tick();
      start();
    };
    if (!isHidden()) start();
    const off = onVisibility(onChange);
    return () => {
      stop();
      off();
    };
  }, [ms]);
}

/** The current time as a `Date`, refreshed every `everyMs` (default 1000). */
export function useNow(everyMs = 1000): Date {
  const [now, setNow] = useState(() => new Date());
  useInterval(() => setNow(new Date()), everyMs);
  return now;
}

interface FetchState<T> {
  key: string;
  data: T | null;
  error: string | null;
  done: boolean;
}

/**
 * Read JSON from an outside HTTPS host through the portyx proxy, by way of the page (the frame
 * itself has no network). The host must be listed in the widget manifest `hosts`. `every`
 * (seconds, minimum 15) refetches on a timer; the timer and any request in flight stop when the
 * widget unmounts. The timer pauses while the tab is hidden; when the tab shows again it fetches
 * once at once if the last fetch is older than `every`. After a failed refresh the last `data`
 * stays and the wait doubles each time (up to 5 minutes); one success sets it back to `every`. A
 * `rate_limited` answer (the page sends `retryAfter`) is not a failure: the wait follows its
 * `Retry-After` (never less than the current wait) and does not double.
 */
export function useFetchJson<T = unknown>(
  url: string,
  options: FetchJsonOptions = {},
): FetchJsonResult<T> {
  const key = url;
  const everyMs =
    options.every === undefined || !Number.isFinite(options.every)
      ? null
      : Math.max(MIN_EVERY_SECONDS, options.every) * 1000;
  const [state, setState] = useState<FetchState<T>>({ key, data: null, error: null, done: false });
  const [nonce, setNonce] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `nonce` restarts the fetch for `refresh`
  useEffect(() => {
    let alive = true;
    let inFlight = false;
    let failures = 0;
    let lastRun = 0;
    /** The wait planned after the last run: what a tab that shows again measures the age against. */
    let planned = everyMs ?? 0;
    /** Set by a `rate_limited` answer for the next plan only: the wait it asked for. */
    let rateLimitWait: number | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancel: (() => void) | null = null;

    /** The wait before the next fetch: `every`, doubled for each failure in a row. */
    const delay = (): number =>
      everyMs === null
        ? 0
        : Math.min(everyMs * 2 ** Math.min(failures, 10), Math.max(MAX_BACKOFF_MS, everyMs));
    const clear = () => {
      if (timer === null) return;
      clearTimeout(timer);
      timer = null;
    };
    /** Plan the next fetch, `wait` ms from now. Nothing is planned while the tab is hidden. */
    const schedule = (wait: number) => {
      clear();
      if (!alive || everyMs === null || isHidden()) return;
      timer = setTimeout(() => void run(), wait);
    };

    const run = async () => {
      if (!alive || inFlight) return;
      clear();
      inFlight = true;
      try {
        const request = requestFetch(url);
        cancel = request.cancel;
        const reply = await request.promise;
        cancel = null;
        if (!alive) return;
        if (reply.ok) {
          failures = 0;
          setState({ key, data: reply.data as T, error: null, done: true });
        } else {
          if (reply.retryAfter !== undefined) {
            // Not a failure: ask again when the proxy said, and keep the wait that was.
            rateLimitWait = Math.max(delay(), Math.max(0, reply.retryAfter) * 1000);
          } else failures++;
          const error = reply.error || `The data could not be loaded (status ${reply.status}).`;
          setState((prev) => ({
            key,
            data: prev.key === key ? prev.data : null,
            error,
            done: true,
          }));
        }
      } finally {
        inFlight = false;
        lastRun = Date.now();
        planned = rateLimitWait ?? delay();
        rateLimitWait = null;
        schedule(planned);
      }
    };

    const onChange = () => {
      if (isHidden()) return clear();
      if (everyMs === null || inFlight) return;
      const age = Date.now() - lastRun;
      if (age >= planned) void run();
      else schedule(planned - age);
    };

    void run();
    const off = onVisibility(onChange);
    return () => {
      alive = false;
      cancel?.();
      clear();
      off();
    };
  }, [url, key, everyMs, nonce]);

  const current: FetchState<T> =
    state.key === key ? state : { key, data: null, error: null, done: false };
  return {
    data: current.data,
    error: current.error,
    loading: !current.done,
    refresh: () => setNonce((n) => n + 1),
  };
}

/** A calm error card inside the frame: what is wrong, in one sentence, with an optional retry. */
export function FrameProblem({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "0.75rem" }}
    >
      <p
        style={{
          ...SMALL,
          margin: 0,
          color: "color-mix(in oklab, var(--foreground) 80%, transparent)",
        }}
      >
        This widget has a problem.
      </p>
      <p style={{ ...SMALL, margin: 0, color: MUTED, overflowWrap: "anywhere" }}>{message}</p>
      {onRetry && <Button onClick={onRetry}>Retry</Button>}
    </div>
  );
}

/**
 * Contains a widget that throws while it renders: the frame body shows the error message, and the
 * tile header and the rest of the dashboard stay (they are on the page, outside the frame).
 */
export class FrameBoundary extends Component<{ children?: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  retry = () => this.setState({ error: null });

  render() {
    if (this.state.error) {
      return <FrameProblem message={this.state.error.message} onRetry={this.retry} />;
    }
    return this.props.children;
  }
}

/**
 * What `import ... from "react"` gives a widget: the names a widget can use from preact/compat
 * (Preact's React-compatible layer). One list, not a spread of the whole library: a name that is
 * not here stays out of the bundle, and the daemon compiler refuses a widget that imports it with a
 * clear error. The daemon compiler's list of React names must equal these keys
 * (`kit.test.tsx` prints the contract).
 */
const reactApi = {
  Children,
  Component,
  Fragment,
  PureComponent,
  StrictMode,
  cloneElement,
  createContext,
  createElement,
  createRef,
  forwardRef,
  isValidElement,
  memo,
  startTransition,
  useCallback,
  useContext,
  useDebugValue,
  useDeferredValue,
  useEffect,
  useId,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  version,
};

/** The names a widget may import from "react", sorted. */
export const REACT_API_NAMES: string[] = Object.keys(reactApi).sort();

/** Everything a compiled widget can read from `window.__portyxKit`. */
export const widgetKit = {
  // `default` lets compiled code written as `import React from "react"` work too.
  React: { ...reactApi, default: reactApi },
  jsx,
  jsxs,
  Fragment,
  Stat,
  List,
  Button,
  Muted,
  useFetchJson,
  useInterval,
  useNow,
};
