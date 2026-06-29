import type { GeoLocation, WeatherResponse, WeatherState } from "@shared";
import type { ConfigStore } from "./config-store";
import type { EventBus } from "./event-bus";

/** Fallback refresh interval when the config doesn't specify one. */
const DEFAULT_INTERVAL_MS = 900_000; // 15 minutes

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

async function defaultFetchWeather(
  lat: number,
  lon: number,
): Promise<Omit<WeatherResponse, "location" | "updatedAt">> {
  const url = new URL(OPEN_METEO_BASE);
  url.searchParams.set("latitude", lat.toFixed(4));
  url.searchParams.set("longitude", lon.toFixed(4));
  url.searchParams.set(
    "current",
    "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day",
  );
  url.searchParams.set("daily", "weather_code,temperature_2m_max,temperature_2m_min");
  url.searchParams.set("temperature_unit", "celsius");
  url.searchParams.set("timezone", "auto");
  url.searchParams.set("forecast_days", "7");

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Open-Meteo responded ${res.status}`);
  return mapOpenMeteoResponse((await res.json()) as OpenMeteoResponse);
}

export interface WeatherServiceOptions {
  /** Injectable fetch function — tests supply a fake, production uses Open-Meteo. */
  fetchFn?: WeatherFetchFn;
  /** Fixed refresh interval (ms). When unset, each cycle reads it from the config. */
  intervalMs?: number;
}

/**
 * The weather engine — the data-fetch analogue of `NowPlayingMonitor`. On a
 * configurable interval (default 15 min) it fetches current conditions + a 7-day
 * forecast from Open-Meteo (no API key) and pushes the result over SSE. Location
 * and interval come from `ConfigStore`; if the location changes between cycles the
 * stale snapshot is cleared immediately. An injectable `fetchFn` makes the service
 * fully testable without network calls. Constructed inert; `start()` begins the loop.
 */
export class WeatherService {
  private readonly store: ConfigStore;
  private readonly bus: EventBus;
  private readonly fetchFn: WeatherFetchFn;
  private readonly fixedInterval?: number;

  private snapshot: WeatherResponse | null = null;
  private lastLocationKey = "";
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;

  constructor(store: ConfigStore, bus: EventBus, options: WeatherServiceOptions = {}) {
    this.store = store;
    this.bus = bus;
    this.fetchFn = options.fetchFn ?? defaultFetchWeather;
    this.fixedInterval = options.intervalMs;
  }

  /** The latest snapshot — what a freshly-connected SSE client / GET is given. */
  get state(): WeatherState {
    return { weather: this.snapshot };
  }

  /** Begin the refresh loop. Idempotent; each cycle is scheduled after the previous completes. */
  start(): void {
    if (this.running) return;
    this.running = true;
    const tick = async () => {
      if (!this.running) return;
      try {
        await this.refresh();
      } catch {
        // A fetch failure must never kill the loop.
      }
      if (!this.running) return;
      const config = await this.store.read();
      const intervalMs = this.fixedInterval ?? config.settings.intervals.weather;
      this.timer = setTimeout(tick, intervalMs);
    };
    void tick();
  }

  /** Stop the refresh loop and release the pending timer. */
  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /**
   * Run one fetch cycle. On success: updates the snapshot and publishes a `weather`
   * SSE event. On failure: keeps stale data (if any), but clears it when the
   * location has changed (stale data for the wrong location is worse than null).
   */
  async refresh(): Promise<WeatherState> {
    const config = await this.store.read();
    const { lat, lon, label } = config.settings.location;
    const locationKey = `${lat},${lon}`;
    const locationChanged = locationKey !== this.lastLocationKey;

    try {
      const data = await this.fetchFn(lat, lon);
      const next: WeatherResponse = { ...data, location: label, updatedAt: Date.now() };
      this.snapshot = next;
      this.lastLocationKey = locationKey;
      this.bus.publish({ type: "weather", data: { weather: next } });
      return { weather: next };
    } catch {
      if (locationChanged) {
        // Don't serve data for the old location — clear and retry next cycle.
        this.snapshot = null;
        this.lastLocationKey = locationKey;
      }
      return { weather: this.snapshot };
    }
  }
}

// ─── Geocoding utility ─────────────────────────────────────────────────────────

const GEOCODING_BASE = "https://geocoding-api.open-meteo.com/v1/search";

interface GeocodingResult {
  results?: Array<{
    latitude: number;
    longitude: number;
    name: string;
    country: string;
  }>;
}

/**
 * Resolve a place name to coordinates using the Open-Meteo Geocoding API
 * (same provider as weather, no API key required). Returns the best match as a
 * `GeoLocation`, or `null` if nothing was found or the request failed.
 */
export async function geocodeLocation(query: string): Promise<GeoLocation | null> {
  try {
    const url = new URL(GEOCODING_BASE);
    url.searchParams.set("name", query);
    url.searchParams.set("count", "1");
    url.searchParams.set("language", "en");
    url.searchParams.set("format", "json");
    const res = await fetch(url.toString());
    if (!res.ok) return null;
    const data = (await res.json()) as GeocodingResult;
    const r = data.results?.[0];
    if (!r) return null;
    return { lat: r.latitude, lon: r.longitude, label: `${r.name}, ${r.country}` };
  } catch {
    return null;
  }
}
