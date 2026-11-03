import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import type { WeatherFetchFn } from "@daemon/services";
import { ConfigStore, EventBus, mapOpenMeteoResponse, WeatherService } from "@daemon/services";
import type { WeatherState } from "@shared";
import type { Hono } from "hono";

let dir: string;
let app: Hono;

const sampleData = mapOpenMeteoResponse({
  current: {
    temperature_2m: 8.5,
    apparent_temperature: 5.2,
    weather_code: 3,
    wind_speed_10m: 12.0,
    is_day: 1,
  },
  daily: {
    time: ["2024-01-15"],
    weather_code: [3],
    temperature_2m_max: [10.0],
    temperature_2m_min: [3.0],
  },
});

const okFetch: WeatherFetchFn = async () => sampleData;
const failFetch: WeatherFetchFn = async () => {
  throw new Error("network error");
};

async function buildApp(
  fetchFn: WeatherFetchFn,
  location?: { lat: number; lon: number; label: string },
) {
  const store = new ConfigStore(dir);
  if (location) await store.patchSettings({ location });
  const bus = new EventBus();
  const weather = new WeatherService(store, bus, { fetchFn });
  return createApp(store, bus, { weather });
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-weather-route-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("GET /api/weather returns { weather: null } before any refresh", async () => {
  app = await buildApp(failFetch);
  const res = await app.request("/api/weather");
  expect(res.status).toBe(200);
  const body = (await res.json()) as WeatherState;
  expect(body.weather).toBeNull();
});

test("GET /api/weather returns the cached snapshot after a successful refresh", async () => {
  const store = new ConfigStore(dir);
  await store.patchSettings({ location: { lat: 47.38, lon: 8.54, label: "Zürich" } });
  const bus = new EventBus();
  const service = new WeatherService(store, bus, { fetchFn: okFetch });
  await service.refresh(); // seed the cache
  app = createApp(store, bus, { weather: service });

  const res = await app.request("/api/weather");
  expect(res.status).toBe(200);
  const body = (await res.json()) as WeatherState;
  expect(body.weather?.location).toBe("Zürich");
  expect(body.weather?.current.conditionCode).toBe(3);
  expect(body.weather?.forecast).toHaveLength(1);
});

test("GET /api/weather response includes updatedAt", async () => {
  const store = new ConfigStore(dir);
  await store.patchSettings({ location: { lat: 51.5, lon: -0.12, label: "London" } });
  const bus = new EventBus();
  const service = new WeatherService(store, bus, { fetchFn: okFetch });
  await service.refresh();
  app = createApp(store, bus, { weather: service });

  const res = await app.request("/api/weather");
  const body = (await res.json()) as WeatherState;
  expect(typeof body.weather?.updatedAt).toBe("number");
  expect(body.weather?.updatedAt).toBeGreaterThan(0);
});

test("GET /api/weather reports no_location while no place is chosen", async () => {
  const store = new ConfigStore(dir);
  await store.patchSettings({ location: { lat: 50.09, lon: 14.42, label: "" } });
  const bus = new EventBus();
  const service = new WeatherService(store, bus, { fetchFn: okFetch });
  await service.refresh();
  app = createApp(store, bus, { weather: service });
  const body = (await (await app.request("/api/weather")).json()) as WeatherState;
  expect(body).toEqual({ weather: null, status: "no_location" });
});
