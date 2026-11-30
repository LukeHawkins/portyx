import type { GeoLocation, LocationSearchResult, WeatherResponse, WeatherState } from "@shared";
import type { ConfigStore } from "./config-store";
import type { EventBus } from "./event-bus";
import { PollLoop } from "./poll-loop";

/** Fallback refresh interval when the config doesn't specify one (15 min). */
const DEFAULT_INTERVAL_MS = 900_000;

/** Abort a weather request that takes longer than this. */
export const FETCH_TIMEOUT_MS = 10_000;

/** Floor for a config-supplied interval, so an old stored value cannot hammer the API. */
const MIN_INTERVAL_MS = 60_000;

/** Largest response body (bytes) read from a weather or geocoding API. */
export const MAX_BODY_BYTES = 256 * 1024;

/** First retry delay after a failed fetch; it doubles per failure, up to the interval. */
const RETRY_BASE_MS = 30_000;

const OPEN_METEO_BASE = "https://api.open-meteo.com/v1/forecast";

/** WMO weather interpretation code → human-readable condition string. */
const WMO_CONDITIONS: Readonly<Record<number, string>> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Icy fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Heavy drizzle",
  56: "Freezing drizzle",
  57: "Heavy freezing drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  66: "Freezing rain",
  67: "Heavy freezing rain",
  71: "Light snow",
  73: "Snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Light showers",
  81: "Showers",
  82: "Heavy showers",
  85: "Snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with hail",
  99: "Thunderstorm with heavy hail",
};

/** Read a JSON body but give up past `MAX_BODY_BYTES`, so a bad server cannot fill memory. */
async function readJsonCapped(res: Response): Promise<unknown> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    throw new Error("Response body too large");
  }
  const reader = res.body?.getReader();
  if (!reader) return JSON.parse(await res.text());
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      void reader.cancel().catch(() => {});
      throw new Error("Response body too large");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(all));
}

export function wmoCondition(code: number): string {
  return WMO_CONDITIONS[code] ?? "Unknown";
}

/** Internal shape of the Open-Meteo v1/forecast response (fields we use). */
interface OpenMeteoResponse {
  current: {
    temperature_2m: number;
    apparent_temperature: number;
    weather_code: number;
    wind_speed_10m: number;
    is_day: number;
  };
  daily: {
    time: string[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
  };
}

/** Map a raw Open-Meteo response to our weather types (location + updatedAt excluded). */
export function mapOpenMeteoResponse(
  raw: OpenMeteoResponse,
): Omit<WeatherResponse, "location" | "updatedAt"> {
  const { current, daily } = raw;
  return {
    current: {
      temperatureC: Math.round(current.temperature_2m * 10) / 10,
      apparentTemperatureC: Math.round(current.apparent_temperature * 10) / 10,
      conditionCode: current.weather_code,
      condition: wmoCondition(current.weather_code),
      windspeedKph: Math.round(current.wind_speed_10m * 10) / 10,
      isDay: current.is_day === 1,
    },
    forecast: daily.time.map((date, i) => ({
      date,
      conditionCode: daily.weather_code[i] ?? 0,
      condition: wmoCondition(daily.weather_code[i] ?? 0),
      highC: Math.round((daily.temperature_2m_max[i] ?? 0) * 10) / 10,
      lowC: Math.round((daily.temperature_2m_min[i] ?? 0) * 10) / 10,
    })),
  };
}

/** Function signature injected into WeatherService (real impl + test fake). */
export type WeatherFetchFn = (
  lat: number,
  lon: number,
) => Promise<Omit<WeatherResponse, "location" | "updatedAt">>;

export async function defaultFetchWeather(
  lat: number,
  lon: number,
): Promise<Omit<WeatherResponse, "location" | "updatedAt">> {
  const url = new URL(OPEN_METEO_BASE);
  // 2 decimals is about 1 km: enough for a forecast, and it does not give a precise
  // home location to a third party.
  url.searchParams.set("latitude", lat.toFixed(2));
  url.searchParams.set("longitude", lon.toFixed(2));
  url.searchParams.set(
    "current",
    "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day",
  );
  url.searchParams.set("daily", "weather_code,temperature_2m_max,temperature_2m_min");
  url.searchParams.set("temperature_unit", "celsius");
  url.searchParams.set("timezone", "auto");
  url.searchParams.set("forecast_days", "7");

  // A hung request must never stall the refresh loop (cycles do not overlap).
  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Open-Meteo responded ${res.status}`);
  return mapOpenMeteoResponse((await readJsonCapped(res)) as OpenMeteoResponse);
}

export interface WeatherServiceOptions {
  /** Injectable fetch function — tests supply a fake, production uses Open-Meteo. */
  fetchFn?: WeatherFetchFn;
  /** Fixed refresh interval (ms). When unset, each cycle reads it from the config. */
  intervalMs?: number;
  /** First retry delay (ms) after a failed fetch. Default 30 s; it doubles per failure. */
  retryBaseMs?: number;
}

/**
 * The weather engine — the data-fetch analogue of `ServiceMonitor` (interval
 * poll → SSE push). On a configurable interval (default 15 min) it fetches current conditions + a 7-day
 * forecast from Open-Meteo (no API key) and pushes the result over SSE. Location
 * and interval come from `ConfigStore`. An empty location label means no place is
 * chosen: nothing is fetched. After a failed fetch it retries at 30 s, 60 s, 120 s
 * and so on, up to the interval. Fetches never run at the same time. If the
 * location changes and the new fetch fails, the stale snapshot is cleared. An injectable `fetchFn` makes the service
 * fully testable without network calls. Constructed inert; `start()` begins the loop.
 */
export class WeatherService {
  private readonly store: ConfigStore;
  private readonly bus: EventBus;
  private readonly fetchFn: WeatherFetchFn;
  private readonly fixedInterval?: number;

  private snapshot: WeatherResponse | null = null;
  private lastLocationKey = "";
  private intervalMs = DEFAULT_INTERVAL_MS;
  private readonly loop: PollLoop;
  private started = false;
  private readonly retryBase: number;
  private failures = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private noLocation = false;
  /** Tail of the refresh queue: the next refresh runs after this one settles. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(store: ConfigStore, bus: EventBus, options: WeatherServiceOptions = {}) {
    this.store = store;
    this.bus = bus;
    this.fetchFn = options.fetchFn ?? defaultFetchWeather;
    this.fixedInterval = options.intervalMs;
    this.retryBase = options.retryBaseMs ?? RETRY_BASE_MS;
    this.loop = new PollLoop({ tick: () => this.refresh(), intervalMs: () => this.intervalMs });
    // Any location change (startup auto-detect, PATCH, import, restore, live config.json
    // edit) goes through the settings-change path: refetch now, not at the next interval.
    store.onSettingsChange((prev, next) => {
      const a = prev.location;
      const b = next.location;
      if (!this.started) return;
      if (a.lat === b.lat && a.lon === b.lon) {
        if (a.label === b.label) return;
        // An empty label is "no place chosen": that change needs a real refresh.
        if (a.label !== "" && b.label !== "" && this.snapshot) {
          // A label-only change: rename the snapshot, no refetch.
          this.snapshot = { ...this.snapshot, location: b.label };
          this.bus.publish({ type: "weather", data: { weather: this.snapshot } });
          return;
        }
      }
      void this.refresh().catch(() => {});
    });
  }

  /** The latest snapshot — what a freshly-connected SSE client / GET is given. */
  get state(): WeatherState {
    return this.noLocation ? { weather: null, status: "no_location" } : { weather: this.snapshot };
  }

  /** Begin the refresh loop (immediate first fetch). Idempotent; cycles never overlap. */
  start(): void {
    this.started = true;
    this.loop.start();
  }

  /** Stop the refresh loop and release the pending timer. */
  stop(): void {
    this.started = false;
    this.loop.stop();
    this.clearRetry();
  }

  private clearRetry(): void {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  /** After a failure, retry sooner than the interval: base, 2x base, 4x base, up to the interval. */
  private scheduleRetry(): void {
    this.clearRetry();
    if (!this.started) return;
    const delay = this.retryBase * 2 ** Math.min(this.failures - 1, 20);
    if (delay >= this.intervalMs) return; // the poll loop covers it
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.refresh().catch(() => {});
    }, delay);
  }

  /**
   * Run one fetch cycle. Cycles are queued, so two callers never fetch at once.
   * With an empty location label nothing is fetched and the state reads `no_location`.
   * On success: updates the snapshot and publishes a `weather` SSE event. On failure:
   * keeps stale data (if any), but clears it when the location has changed (stale data
   * for the wrong location is worse than null), and schedules a retry.
   */
  refresh(): Promise<WeatherState> {
    const run = this.queue.then(() => this.refreshOnce());
    this.queue = run.catch(() => {});
    return run;
  }

  private async refreshOnce(): Promise<WeatherState> {
    this.clearRetry();
    const config = await this.store.read();
    this.intervalMs =
      this.fixedInterval ?? Math.max(MIN_INTERVAL_MS, config.settings.intervals.weather);
    const { lat, lon, label } = config.settings.location;

    if (label === "") {
      const hadData = this.snapshot !== null || !this.noLocation;
      this.snapshot = null;
      this.lastLocationKey = "";
      this.failures = 0;
      this.noLocation = true;
      if (hadData) this.bus.publish({ type: "weather", data: this.state });
      return this.state;
    }
    const hadNoLocation = this.noLocation;
    this.noLocation = false;
    // The web holds "no_location": tell it that a place is now set, even if the fetch fails.
    if (hadNoLocation) this.bus.publish({ type: "weather", data: this.state });

    const locationKey = `${lat},${lon}`;
    const locationChanged = locationKey !== this.lastLocationKey;

    try {
      const data = await this.fetchFn(lat, lon);
      // The location moved while this fetch ran: the result is for the old place.
      // The change already queued its own refresh, so drop this one.
      const now = (await this.store.read()).settings.location;
      if (`${now.lat},${now.lon}` !== locationKey) return { weather: this.snapshot };
      const next: WeatherResponse = { ...data, location: now.label, updatedAt: Date.now() };
      this.snapshot = next;
      this.lastLocationKey = locationKey;
      this.failures = 0;
      this.bus.publish({ type: "weather", data: { weather: next } });
      return { weather: next };
    } catch {
      if (locationChanged) {
        // Don't serve data for the old location: clear it, the retry fetches the new one.
        this.snapshot = null;
        this.lastLocationKey = locationKey;
      }
      this.failures++;
      this.scheduleRetry();
      return { weather: this.snapshot };
    }
  }
}

// ─── Geocoding utility ─────────────────────────────────────────────────────────

const GEOCODING_BASE = "https://geocoding-api.open-meteo.com/v1/search";

/** Abort a place search that takes longer than this. */
export const GEOCODE_TIMEOUT_MS = 10_000;

/** Wait before the one retry of a failed place search (ms). */
export const GEOCODE_RETRY_DELAY_MS = 500;

/** Most candidates one place search returns. */
export const GEOCODE_MAX_RESULTS = 8;

const GEOCODE_CACHE_MAX = 100;
const GEOCODE_CACHE_TTL_MS = 600_000;

interface GeocodingResult {
  results?: Array<{
    latitude: number;
    longitude: number;
    name: string;
    admin1?: string;
    country?: string;
  }>;
}

const geocodeCache = new Map<string, { at: number; results: LocationSearchResult[] }>();

/** Test hook: forget every cached search. */
export function clearGeocodeCache(): void {
  geocodeCache.clear();
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Search places by name with the Open-Meteo Geocoding API (HTTPS, no key). Returns up
 * to 8 candidates labelled "City, Region, Country", coordinates rounded to 2 decimals.
 * Retries once after 500 ms on a network error or timeout. Throws on a network error, timeout or bad response; the caller decides how to report it.
 * Results are cached in memory for a short time. The query is never logged.
 */
export async function searchLocations(
  query: string,
  fetchFn: typeof fetch = fetch,
  retryDelayMs = GEOCODE_RETRY_DELAY_MS,
): Promise<LocationSearchResult[]> {
  const key = query.toLowerCase();
  const hit = geocodeCache.get(key);
  if (hit && Date.now() - hit.at < GEOCODE_CACHE_TTL_MS) return hit.results;
  const url = new URL(GEOCODING_BASE);
  url.searchParams.set("name", query);
  url.searchParams.set("count", String(GEOCODE_MAX_RESULTS));
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");
  const attempt = () =>
    fetchFn(url.toString(), { signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS) });
  let res: Response;
  try {
    res = await attempt();
  } catch {
    // A network error or a timeout: try once more. A 4xx answer is not retried (below).
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    res = await attempt();
  }
  if (!res.ok) throw new Error(`Geocoding responded ${res.status}`);
  const data = (await readJsonCapped(res)) as GeocodingResult;
  const results: LocationSearchResult[] = [];
  for (const r of data.results ?? []) {
    if (typeof r.latitude !== "number" || typeof r.longitude !== "number" || !r.name) continue;
    const parts: string[] = [r.name];
    for (const part of [r.admin1, r.country]) {
      if (part && !parts.includes(part)) parts.push(part);
    }
    results.push({
      label: parts.join(", "),
      lat: round2(r.latitude),
      lon: round2(r.longitude),
      ...(r.country ? { country: r.country } : {}),
    });
    if (results.length >= GEOCODE_MAX_RESULTS) break;
  }
  if (geocodeCache.size >= GEOCODE_CACHE_MAX) {
    const oldest = geocodeCache.keys().next().value;
    if (oldest !== undefined) geocodeCache.delete(oldest);
  }
  geocodeCache.set(key, { at: Date.now(), results });
  return results;
}

/**
 * Resolve a place name to its best match as a `GeoLocation`, or `null` if nothing was
 * found or the request failed.
 */
export async function geocodeLocation(query: string): Promise<GeoLocation | null> {
  try {
    const [r] = await searchLocations(query);
    return r ? { lat: r.lat, lon: r.lon, label: r.label } : null;
  } catch {
    return null;
  }
}
