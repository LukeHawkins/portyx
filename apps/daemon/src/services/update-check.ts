import { buildInfo } from "@daemon/build-info";
import type { UpdateState } from "@shared";
import type { ConfigStore } from "./config-store";

const RELEASE_URL = "https://api.github.com/repos/LukeHawkins/portyx/releases/latest";
/** The first check runs a few minutes after start, never on the start path. */
const FIRST_DELAY_MS = 3 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const TIMEOUT_MS = 10_000;
/** A later check never runs sooner than this after the last attempt, even when the setting flips. */
const MIN_GAP_MS = 60 * 60_000;

/** Parse `v0.1.1` or `0.1.1` into numbers. Null for anything else (a pre-release tag, junk). */
export function parseVersion(text: string): [number, number, number] | null {
  const m = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(text.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** True when `latest` is a newer release than `current`. A `dev` or malformed version is never older. */
export function isNewer(latest: string, current: string): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if ((a[i] as number) !== (b[i] as number)) return (a[i] as number) > (b[i] as number);
  }
  return false;
}

export interface UpdateCheckOptions {
  /** Defaults to the global `fetch`. Tests inject a fake: no real request runs in tests. */
  fetchFn?: typeof fetch;
  /** The running version. Defaults to `buildInfo().version`. */
  version?: string;
  firstDelayMs?: number;
  intervalMs?: number;
  /** Defaults to reading `PORTYX_UPDATE_CHECK` (`off` stops the check). */
  envOff?: () => boolean;
  now?: () => number;
}

/**
 * The daily update check. One request to the GitHub releases API a day at most, none while
 * `settings.updateCheck` is false, `PORTYX_UPDATE_CHECK=off`, or the version is `dev`. Inert until
 * `start()`: construction sets no timer and makes no request. Every timer is unref'd, and every
 * failure is silent (the last good result stays).
 */
export class UpdateCheck {
  private readonly store: ConfigStore;
  private readonly fetchFn: typeof fetch;
  private readonly version: string;
  private readonly firstDelayMs: number;
  private readonly intervalMs: number;
  private readonly envOff: () => boolean;
  private readonly now: () => number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private started = false;
  private running = false;
  private lastAttempt = 0;
  private latest: string | null = null;
  private url: string | null = null;
  private checkedAt: string | null = null;

  constructor(store: ConfigStore, options: UpdateCheckOptions = {}) {
    this.store = store;
    this.fetchFn = options.fetchFn ?? fetch;
    this.version = options.version ?? buildInfo().version;
    this.firstDelayMs = options.firstDelayMs ?? FIRST_DELAY_MS;
    this.intervalMs = options.intervalMs ?? DAY_MS;
    this.envOff = options.envOff ?? (() => process.env.PORTYX_UPDATE_CHECK === "off");
    this.now = options.now ?? Date.now;
    // Switching the check off stops the timer. Switching it on schedules a check.
    store.onSettingsChange((prev, next) => {
      if (!this.started) return;
      const was = prev.updateCheck !== false;
      const is = next.updateCheck !== false;
      if (was === is) return;
      if (is) this.schedule(this.firstDelayMs);
      else this.clearTimer();
    });
  }

  /** What `GET /api/update` answers. */
  get state(): UpdateState {
    return {
      current: this.version,
      latest: this.latest,
      available: this.latest !== null && isNewer(this.latest, this.version),
      url: this.url,
      checkedAt: this.checkedAt,
    };
  }

  /** Schedule the first check. Idempotent. A source run (`dev`) or `PORTYX_UPDATE_CHECK=off` never checks. */
  start(): void {
    if (this.started || this.version === "dev" || this.envOff()) return;
    this.started = true;
    this.schedule(this.firstDelayMs);
  }

  /** Cancel the pending timer. */
  stop(): void {
    this.started = false;
    this.clearTimer();
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private schedule(delayMs: number): void {
    this.clearTimer();
    if (!this.started) return;
    // Never sooner than MIN_GAP_MS after the last attempt: flipping the switch cannot cause a burst.
    const wait = Math.max(delayMs, this.lastAttempt + MIN_GAP_MS - this.now());
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.check().finally(() => this.schedule(this.intervalMs));
    }, wait);
    this.timer.unref?.();
  }

  /** One check. Resolves with the state, never rejects. Makes no request when the check is off. */
  async check(): Promise<UpdateState> {
    if (this.running || this.version === "dev" || this.envOff()) return this.state;
    this.running = true;
    try {
      const settings = (await this.store.read()).settings;
      if (settings.updateCheck === false) return this.state;
      this.lastAttempt = this.now();
      const res = await this.fetchFn(RELEASE_URL, {
        headers: {
          "User-Agent": `portyx/${this.version}`,
          Accept: "application/vnd.github+json",
        },
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) {
        console.warn(`update check: GitHub answered ${res.status}`);
        return this.state;
      }
      const body = (await res.json()) as { tag_name?: unknown; html_url?: unknown };
      const tag = typeof body.tag_name === "string" ? body.tag_name : "";
      const url = typeof body.html_url === "string" ? body.html_url : "";
      const parsed = parseVersion(tag);
      if (!parsed || !url.startsWith("https://github.com/LukeHawkins/portyx/")) {
        console.warn("update check: unexpected answer from GitHub");
        return this.state;
      }
      this.latest = parsed.join(".");
      this.url = url;
      this.checkedAt = new Date(this.now()).toISOString();
    } catch {
      console.warn("update check: could not reach GitHub, will try again later");
    } finally {
      this.running = false;
    }
    return this.state;
  }
}
