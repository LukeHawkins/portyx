import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DaemonEvent, WeatherState } from "@shared";
import { ConfigStore } from "./config-store";
import { EventBus } from "./event-bus";
import {
  clearGeocodeCache,
  defaultFetchWeather,
  FETCH_TIMEOUT_MS,
  mapOpenMeteoResponse,
  searchLocations,
  type WeatherFetchFn,
  WeatherService,
  wmoCondition,
} from "./weather-service";

let dir: string;
let store: ConfigStore;
let bus: EventBus;
let events: DaemonEvent[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-weather-"));
  store = new ConfigStore(dir);
  bus = new EventBus();
  events = [];
  bus.subscribe((e) => events.push(e));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

// ─── wmoCondition ─────────────────────────────────────────────────────────────

test("wmoCondition maps known codes correctly", () => {
  expect(wmoCondition(0)).toBe("Clear sky");
  expect(wmoCondition(2)).toBe("Partly cloudy");
  expect(wmoCondition(63)).toBe("Rain");
  expect(wmoCondition(95)).toBe("Thunderstorm");
});

test("wmoCondition returns 'Unknown' for an unmapped code", () => {
  expect(wmoCondition(999)).toBe("Unknown");
});

// ─── mapOpenMeteoResponse ─────────────────────────────────────────────────────

const sampleRaw = {
  current: {
    temperature_2m: 12.456,
    apparent_temperature: 9.0,
    weather_code: 2,
    wind_speed_10m: 15.0,
    is_day: 1,
  },
  daily: {
    time: ["2024-01-15", "2024-01-16"],
    weather_code: [2, 63],
    temperature_2m_max: [14.5, 11.2],
    temperature_2m_min: [6.3, 3.7],
  },
};

test("mapOpenMeteoResponse maps current conditions correctly", () => {
  const result = mapOpenMeteoResponse(sampleRaw);
  expect(result.current.temperatureC).toBe(12.5); // rounded to 1dp
  expect(result.current.apparentTemperatureC).toBe(9.0);
  expect(result.current.conditionCode).toBe(2);
  expect(result.current.condition).toBe("Partly cloudy");
  expect(result.current.windspeedKph).toBe(15.0);
  expect(result.current.isDay).toBe(true);
});

test("mapOpenMeteoResponse maps the forecast array correctly", () => {
  const { forecast } = mapOpenMeteoResponse(sampleRaw);
  expect(forecast).toHaveLength(2);
  expect(forecast[0]).toMatchObject({
    date: "2024-01-15",
    conditionCode: 2,
    condition: "Partly cloudy",
    highC: 14.5,
    lowC: 6.3,
  });
  expect(forecast[1]).toMatchObject({
    date: "2024-01-16",
    conditionCode: 63,
    condition: "Rain",
    highC: 11.2,
    lowC: 3.7,
  });
});

test("mapOpenMeteoResponse sets isDay false when is_day is 0", () => {
  const result = mapOpenMeteoResponse({
    ...sampleRaw,
    current: { ...sampleRaw.current, is_day: 0 },
  });
  expect(result.current.isDay).toBe(false);
});

// ─── WeatherService ───────────────────────────────────────────────────────────

function makeFetch(
  opts: { succeed?: boolean; data?: ReturnType<typeof mapOpenMeteoResponse> } = {},
): WeatherFetchFn {
  const data = opts.data ?? mapOpenMeteoResponse(sampleRaw);
  const succeed = opts.succeed ?? true;
  return async () => {
    if (!succeed) throw new Error("network error");
    return data;
  };
}

function lastWeather(): WeatherState["weather"] {
  const last = events.at(-1);
  if (last?.type !== "weather") return undefined as never;
  return (last.data as WeatherState).weather;
}

test("state is null before any refresh", () => {
  const service = new WeatherService(store, bus, { fetchFn: makeFetch() });
  expect(service.state.weather).toBeNull();
});

test("refresh fetches weather, caches the snapshot, and pushes an SSE event", async () => {
  const service = new WeatherService(store, bus, { fetchFn: makeFetch() });
  const result = await service.refresh();

  expect(result.weather).not.toBeNull();
  expect(result.weather?.current.conditionCode).toBe(2);
  expect(service.state.weather).toBe(result.weather); // same ref
  expect(events).toHaveLength(1);
  expect(events[0].type).toBe("weather");
  expect(lastWeather()?.current.conditionCode).toBe(2);
});

test("refresh uses location label from config", async () => {
  await store.patchSettings({ location: { lat: 47.38, lon: 8.54, label: "Zürich" } });
  const service = new WeatherService(store, bus, { fetchFn: makeFetch() });
  const { weather } = await service.refresh();
  expect(weather?.location).toBe("Zürich");
});

test("refresh passes the configured lat/lon to the fetch function", async () => {
  await store.patchSettings({ location: { lat: 48.85, lon: 2.35, label: "Paris" } });
  let fetchCalled = false;
  let receivedLat = 0;
  let receivedLon = 0;
  const service = new WeatherService(store, bus, {
    fetchFn: async (lat, lon) => {
      fetchCalled = true;
      receivedLat = lat;
      receivedLon = lon;
      return mapOpenMeteoResponse(sampleRaw);
    },
  });
  await service.refresh();
  expect(fetchCalled).toBe(true);
  expect(receivedLat).toBe(48.85);
  expect(receivedLon).toBe(2.35);
});

test("on fetch failure the stale snapshot is returned without a new SSE event", async () => {
  let fail = false;
  const service = new WeatherService(store, bus, {
    fetchFn: async () => {
      if (fail) throw new Error("network error");
      return mapOpenMeteoResponse(sampleRaw);
    },
  });
  await service.refresh(); // populate the cache
  const stale = service.state.weather;
  events.length = 0;

  fail = true;
  const result = await service.refresh();

  expect(result.weather).toBe(stale); // stale data preserved
  expect(events).toHaveLength(0); // no push on failure
});

test("location change clears stale snapshot when the fetch also fails", async () => {
  const service = new WeatherService(store, bus, {
    fetchFn: async () => {
      throw new Error("offline");
    },
  });
  // Manually seed state as if a previous location had been fetched.
  Object.assign(service, {
    snapshot: { location: "London", current: {}, forecast: [], updatedAt: 0 },
    lastLocationKey: "51.5074,-0.1278",
  });

  // Change location in config.
  await store.patchSettings({ location: { lat: 47.38, lon: 8.54, label: "Zürich" } });

  const result = await service.refresh();
  // Stale London data must be cleared — the location changed.
  expect(result.weather).toBeNull();
});

test("each successful refresh publishes a new SSE event", async () => {
  const service = new WeatherService(store, bus, { fetchFn: makeFetch() });
  await service.refresh();
  await service.refresh();
  expect(events).toHaveLength(2);
});

test("updatedAt is set to a recent timestamp on successful fetch", async () => {
  const before = Date.now();
  const service = new WeatherService(store, bus, { fetchFn: makeFetch() });
  const { weather } = await service.refresh();
  expect(weather?.updatedAt).toBeGreaterThanOrEqual(before);
  expect(weather?.updatedAt).toBeLessThanOrEqual(Date.now());
});

test("the weather request rounds coordinates to 2 decimals and has a 10 s timeout", async () => {
  const realFetch = globalThis.fetch;
  const realTimeout = AbortSignal.timeout;
  const seen: { url: string; signal?: AbortSignal | null }[] = [];
  const timeouts: number[] = [];
  AbortSignal.timeout = ((ms: number) => {
    timeouts.push(ms);
    return realTimeout.call(AbortSignal, ms);
  }) as typeof AbortSignal.timeout;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), signal: init?.signal });
    return new Response(
      JSON.stringify({
        current: {
          temperature_2m: 1,
          apparent_temperature: 1,
          weather_code: 0,
          wind_speed_10m: 1,
          is_day: 1,
        },
        daily: { time: [], weather_code: [], temperature_2m_max: [], temperature_2m_min: [] },
      }),
    );
  }) as unknown as typeof fetch;
  try {
    await defaultFetchWeather(50.087654, 14.421234);
  } finally {
    globalThis.fetch = realFetch;
    AbortSignal.timeout = realTimeout;
  }
  const url = new URL(seen[0]?.url ?? "");
  expect(url.searchParams.get("latitude")).toBe("50.09");
  expect(url.searchParams.get("longitude")).toBe("14.42");
  expect(seen[0]?.signal).toBeInstanceOf(AbortSignal);
  expect(timeouts).toEqual([10_000]);
  expect(FETCH_TIMEOUT_MS).toBe(10_000);
});

// ─── location changes refetch immediately ─────────────────────────────────────

function coordFetch(seen: number[]): WeatherFetchFn {
  const data = mapOpenMeteoResponse(sampleRaw);
  return async (lat) => {
    seen.push(lat);
    return data;
  };
}

async function until(cond: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !cond(); i++) await Bun.sleep(10);
}

test("a location PATCH refetches the weather at once", async () => {
  const seen: number[] = [];
  const service = new WeatherService(store, bus, {
    fetchFn: coordFetch(seen),
    intervalMs: 3_600_000,
  });
  service.start();
  await until(() => seen.length === 1);
  await store.patchSettings({ location: { lat: 38.72, lon: -9.14, label: "Lisbon" } });
  await until(() => seen.length === 2);
  service.stop();
  expect(seen[1]).toBe(38.72);
  expect(service.state.weather?.location).toBe("Lisbon");
});

test("a live config.json edit of the location refetches the weather", async () => {
  const seen: number[] = [];
  await store.patchSettings({ showClockSweep: false }); // writes config.json
  const service = new WeatherService(store, bus, {
    fetchFn: coordFetch(seen),
    intervalMs: 3_600_000,
  });
  service.start();
  await until(() => seen.length === 1);
  const file = join(dir, "config.json");
  const cfg = JSON.parse(await Bun.file(file).text());
  cfg.settings.location = { lat: 40.42, lon: -3.7, label: "Madrid", auto: false };
  await Bun.write(file, JSON.stringify(cfg));
  await store.reloadFromDisk();
  await until(() => seen.length === 2);
  service.stop();
  expect(seen[1]).toBe(40.42);
});

test("an unchanged location does not refetch", async () => {
  const seen: number[] = [];
  const service = new WeatherService(store, bus, {
    fetchFn: coordFetch(seen),
    intervalMs: 3_600_000,
  });
  service.start();
  await until(() => seen.length === 1);
  await store.patchSettings({ showClockSweep: false });
  await Bun.sleep(50);
  service.stop();
  expect(seen).toHaveLength(1);
});

test("a slow fetch for the old location never overwrites the new one", async () => {
  const data = mapOpenMeteoResponse(sampleRaw);
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => {
    release = r;
  });
  let calls = 0;
  const fetchFn: WeatherFetchFn = async (lat) => {
    if (++calls === 1) await gate; // the London fetch hangs
    return { ...data, current: { ...data.current, temperatureC: lat } };
  };
  const service = new WeatherService(store, bus, { fetchFn, intervalMs: 3_600_000 });
  service.start();
  await until(() => calls === 1);
  await store.patchSettings({ location: { lat: 38.72, lon: -9.14, label: "Lisbon" } });
  await until(() => service.state.weather?.location === "Lisbon");
  release();
  await Bun.sleep(50);
  service.stop();
  expect(service.state.weather?.location).toBe("Lisbon");
  expect(service.state.weather?.current.temperatureC).toBe(38.72);
});

// ─── place search ─────────────────────────────────────────────────────────────

test("searchLocations maps, labels, rounds and caches results", async () => {
  clearGeocodeCache();
  const real = globalThis.fetch;
  let calls = 0;
  let seenUrl = "";
  globalThis.fetch = (async (url: string | URL | Request) => {
    calls++;
    seenUrl = String(url);
    return new Response(
      JSON.stringify({
        results: [
          {
            name: "Lisbon",
            latitude: 38.72509,
            longitude: -9.1498,
            admin1: "Lisbon District",
            country: "Portugal",
          },
          { name: "Singapore", latitude: 1.28967, longitude: 103.85007, country: "Singapore" },
        ],
      }),
      { status: 200 },
    );
  }) as typeof fetch;
  try {
    const a = await searchLocations("Lisbon");
    const b = await searchLocations("lisbon");
    expect(calls).toBe(1);
    expect(b).toEqual(a);
    expect(seenUrl.startsWith("https://geocoding-api.open-meteo.com/")).toBe(true);
    expect(seenUrl).toContain("count=8");
    expect(a[0]).toEqual({
      label: "Lisbon, Lisbon District, Portugal",
      lat: 38.73,
      lon: -9.15,
      country: "Portugal",
    });
    expect(a[1]?.label).toBe("Singapore");
  } finally {
    globalThis.fetch = real;
    clearGeocodeCache();
  }
});
