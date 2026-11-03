/**
 * Weather contract. The daemon fetches current conditions and a 7-day forecast
 * from Open-Meteo (no API key required) and pushes results to the SPA over SSE
 * on a configurable interval (default 15 min). WMO weather codes are pre-resolved
 * to condition strings by the daemon; the frontend uses the codes for icon mapping.
 */

/** Current weather conditions at the configured location. */
export interface WeatherCurrent {
  /** Air temperature in °C. */
  temperatureC: number;
  /** Perceived "feels like" temperature in °C. */
  apparentTemperatureC: number;
  /** WMO weather interpretation code. */
  conditionCode: number;
  /** Human-readable condition derived from `conditionCode` (e.g. "Partly cloudy"). */
  condition: string;
  /** Wind speed in km/h. */
  windspeedKph: number;
  /** Whether it is currently daytime at the location. */
  isDay: boolean;
}

/** One day in the forecast. */
export interface WeatherDay {
  /** ISO date string (YYYY-MM-DD). */
  date: string;
  /** WMO weather interpretation code for the dominant condition. */
  conditionCode: number;
  /** Human-readable condition. */
  condition: string;
  /** Daytime high in °C. */
  highC: number;
  /** Overnight low in °C. */
  lowC: number;
}

/** The full weather payload — the `/api/weather` body and the SSE `weather` event data. */
export interface WeatherResponse {
  /** Location label from settings (e.g. "Zürich"). */
  location: string;
  current: WeatherCurrent;
  /** Up to 7-day forecast starting from today. */
  forecast: WeatherDay[];
  /** Unix timestamp (ms) when this data was last fetched from Open-Meteo. */
  updatedAt: number;
}

/** The weather snapshot — always returned from the GET, nullable until first fetch. */
export interface WeatherState {
  weather: WeatherResponse | null;
  /**
   * Why `weather` is null, when the web can act on it. `"no_location"`: no place is
   * chosen yet (empty location label), so nothing is fetched. Absent otherwise.
   */
  status?: "no_location";
}
