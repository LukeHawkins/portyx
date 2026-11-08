import { type FetchJsonOptions, type FetchJsonResult, WIDGET_KIT_GLOBAL } from "@shared";
import { focusRing } from "@web/components/ui/settings-primitives";
import { cn } from "@web/lib/utils";
import * as React from "react";
import {
  createContext,
  Fragment,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { jsx, jsxs } from "react/jsx-runtime";

/**
 * The widget kit: what a user widget (`<rice>/widgets/<id>/tile.tsx`) may import from "portyx",
 * "react" and "react/jsx-runtime". The compiled widget reads all of it from
 * `window.__portyxKit` (see `installWidgetKit`), so it bundles no second copy of React.
 *
 * The public part (everything except React and the jsx runtime) is declared in
 * `packages/shared/src/widget-kit-dts.ts`. Keep both in step: `kit.test.tsx` fails when they differ.
 */

/** The props every widget component gets. A widget renders the tile BODY only. */
export interface WidgetProps {
  id: string;
  title: string;
}

/** The id of the widget being rendered. `WidgetTile` provides it; `useFetchJson` reads it. */
export const WidgetIdContext = createContext<string>("");

const MIN_EVERY_SECONDS = 15;

/** After a failed refresh the wait doubles each time, up to this many milliseconds. */
const MAX_BACKOFF_MS = 5 * 60 * 1000;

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
    <div className="flex flex-col gap-1">
      <span className="font-medium text-[0.7rem] text-muted-foreground uppercase tracking-[0.2em]">
        {label}
      </span>
      <span className="font-display text-4xl text-foreground leading-none lining-nums">
        {value}
      </span>
      {sub !== undefined && <span className="text-muted-foreground text-sm">{sub}</span>}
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

const rowCls =
  "flex items-baseline justify-between gap-3 border-border border-b py-2 last:border-b-0";

/** Rows of a label and an optional value. A row with an http(s) `href` opens it in a new tab. */
export function List({ items }: { items: { label: string; value?: string; href?: string }[] }) {
  return (
    <ul className="flex flex-col">
      {items.map((item, i) => {
        const inner = (
          <>
            <span className="min-w-0 truncate text-foreground/90 text-sm">{item.label}</span>
            {item.value !== undefined && (
              <span className="shrink-0 text-muted-foreground text-sm tabular-nums">
                {item.value}
              </span>
            )}
          </>
        );
        return (
          // The list is static between renders, so the index is a stable key.
          // biome-ignore lint/suspicious/noArrayIndexKey: rows have no id
          <li key={i}>
            {item.href !== undefined && isWebUrl(item.href) ? (
              <a
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  rowCls,
                  "rounded-sm transition-colors hover:text-foreground",
                  focusRing,
                )}
              >
                {inner}
              </a>
            ) : (
              <div className={rowCls}>{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A neutral bordered button, the same look as the buttons in Settings. */
export function Button({ onClick, children }: { onClick: () => void; children?: ReactNode }) {
  return (
    <button
      type="button"
      onClick={() => onClick()}
      className={`cursor-pointer self-start rounded-lg border border-border bg-foreground/[0.04] px-3 py-1.5 font-medium text-foreground text-sm transition-colors hover:bg-foreground/[0.08] ${focusRing}`}
    >
      {children}
    </button>
  );
}

/** Small muted text for notes, hints and empty states. */
export function Muted({ children }: { children?: ReactNode }) {
  return <p className="text-muted-foreground text-sm">{children}</p>;
}

/** True while the tab is hidden. A hidden tab runs no timers of the kit: the daemon can idle. */
const tabHidden = (): boolean => typeof document !== "undefined" && document.hidden;

/**
 * Run `fn` every `ms` milliseconds while mounted. `fn` may change between renders. The timer stops
 * while the tab is hidden. When the tab shows again, `fn` runs once at once if the last run is
 * older than `ms`.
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
    const onVisibility = () => {
      if (tabHidden()) return stop();
      if (timer !== null) return;
      if (Date.now() - lastRun >= ms) tick();
      start();
    };
    if (!tabHidden()) start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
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

/** A failed proxy answer: one plain sentence, and the wait when the proxy said `rate_limited`. */
class ProxyError extends Error {
  constructor(
    message: string,
    /** Set for a `rate_limited` answer: it is not a failure, so it does not double the wait. */
    readonly rateLimited: boolean,
    /** The `Retry-After` header in milliseconds, when it is a number of seconds. */
    readonly retryAfterMs: number | null,
  ) {
    super(message);
  }
}

/** A `ProxyError` from a failed proxy answer: the `{ error, code }` body, else the status. */
async function proxyError(res: Response): Promise<ProxyError> {
  const body = (await res.json().catch(() => null)) as { error?: unknown; code?: unknown } | null;
  const message =
    body && typeof body.error === "string" && body.error
      ? body.error
      : `The data could not be loaded (status ${res.status}).`;
  const header = res.headers.get("retry-after");
  const seconds = header === null || header.trim() === "" ? Number.NaN : Number(header);
  const retryAfterMs = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null;
  return new ProxyError(message, body?.code === "rate_limited", retryAfterMs);
}

/**
 * Read JSON from an outside HTTPS host through the daemon proxy. The host must be listed in the
 * widget manifest `hosts`. `every` (seconds, minimum 15) refetches on a timer; the timer and any
 * request in flight stop when the widget unmounts. The timer pauses while the tab is hidden; when
 * the tab shows again it fetches once at once if the last fetch is older than `every`. After a
 * failed refresh the last `data` stays and the wait doubles each time (up to 5 minutes); one
 * success sets it back to `every`. A `rate_limited` answer is not a failure: the wait follows its
 * `Retry-After` (never less than the current wait) and does not double.
 */
export function useFetchJson<T = unknown>(
  url: string,
  options: FetchJsonOptions = {},
): FetchJsonResult<T> {
  const id = useContext(WidgetIdContext);
  const key = `${id}\u0000${url}`;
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
    const controller = new AbortController();
    const proxy = `/api/widgets/${encodeURIComponent(id)}/fetch?url=${encodeURIComponent(url)}`;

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
      if (!alive || everyMs === null || tabHidden()) return;
      timer = setTimeout(() => void run(), wait);
    };

    const run = async () => {
      if (!alive || inFlight) return;
      clear();
      inFlight = true;
      try {
        const res = await fetch(proxy, { signal: controller.signal });
        if (!res.ok) throw await proxyError(res);
        const data = (await res.json().catch(() => {
          throw new Error("The answer was not valid JSON.");
        })) as T;
        failures = 0;
        if (alive) setState({ key, data, error: null, done: true });
      } catch (e) {
        if (!alive) return;
        if (e instanceof ProxyError && e.rateLimited) {
          // Not a failure: ask again when the proxy said, and keep the wait that was.
          rateLimitWait = Math.max(delay(), e.retryAfterMs ?? 0);
        } else failures++;
        const error =
          e instanceof Error && e.name !== "TypeError" ? e.message : "Could not reach portyx.";
        setState((prev) => ({ key, data: prev.key === key ? prev.data : null, error, done: true }));
      } finally {
        inFlight = false;
        lastRun = Date.now();
        planned = rateLimitWait ?? delay();
        rateLimitWait = null;
        schedule(planned);
      }
    };

    const onVisibility = () => {
      if (tabHidden()) return clear();
      if (everyMs === null || inFlight) return;
      const age = Date.now() - lastRun;
      if (age >= planned) void run();
      else schedule(planned - age);
    };

    void run();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      controller.abort();
      clear();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [id, url, key, everyMs, nonce]);

  const current: FetchState<T> =
    state.key === key ? state : { key, data: null, error: null, done: false };
  return {
    data: current.data,
    error: current.error,
    loading: !current.done,
    refresh: () => setNonce((n) => n + 1),
  };
}

/** Everything a compiled widget can read from `window.__portyxKit`. */
export const widgetKit = {
  // `default` lets compiled code written as `import React from "react"` work too.
  React: { ...React, default: React },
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

/** Put the kit on `window.__portyxKit`. Call before any widget module loads. Safe to repeat. */
export function installWidgetKit(): void {
  (window as unknown as Record<string, unknown>)[WIDGET_KIT_GLOBAL] = widgetKit;
}
