import { afterEach, expect, test } from "bun:test";
import type { WeatherState } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OPEN_SETTINGS_EVENT, WeatherTile } from "@web/components/tiles/weather-tile";

afterEach(cleanup);

const sampleWeather: WeatherState = {
  weather: {
    location: "Zürich",
    current: {
      temperatureC: 8.5,
      apparentTemperatureC: 5.2,
      conditionCode: 2,
      condition: "Partly cloudy",
      windspeedKph: 12.0,
      isDay: true,
    },
    forecast: [
      {
        date: "2024-01-15",
        conditionCode: 2,
        condition: "Partly cloudy",
        highC: 10.5,
        lowC: 3.2,
      },
      {
        date: "2024-01-16",
        conditionCode: 63,
        condition: "Rain",
        highC: 8.0,
        lowC: 2.1,
      },
    ],
    updatedAt: 1705312800000,
  },
};

function renderWith(state: WeatherState) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData<WeatherState>(["weather"], state);
  render(
    <QueryClientProvider client={queryClient}>
      <WeatherTile />
    </QueryClientProvider>,
  );
}

test("renders current temperature and condition", () => {
  renderWith(sampleWeather);
  expect(screen.getByText("9°")).toBeTruthy(); // Math.round(8.5) = 9
  expect(screen.getByText("Partly cloudy")).toBeTruthy();
});

test("renders the location label in the tile header", () => {
  renderWith(sampleWeather);
  expect(screen.getByText("Zürich")).toBeTruthy();
});

test("renders forecast day entries with highs and lows", () => {
  renderWith(sampleWeather);
  // First day is "Today", second is a weekday abbreviation.
  expect(screen.getByText("Today")).toBeTruthy();
  // High/low temperatures (rounded).
  expect(screen.getAllByText("11°")).toBeTruthy(); // Math.round(10.5)
  expect(screen.getAllByText("3°")).toBeTruthy(); // Math.round(3.2)
  expect(screen.getAllByText("8°")).toBeTruthy(); // Math.round(8.0)
  expect(screen.getAllByText("2°")).toBeTruthy(); // Math.round(2.1)
});

test("shows the empty state when weather is null", () => {
  renderWith({ weather: null });
  expect(screen.getByText("Weather unavailable")).toBeTruthy();
});

function renderWithConfig(state: WeatherState, label: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData<WeatherState>(["weather"], state);
  queryClient.setQueryData(["config"], { settings: { location: { label, lat: 0, lon: 0 } } });
  render(
    <QueryClientProvider client={queryClient}>
      <WeatherTile />
    </QueryClientProvider>,
  );
}

test("with no city chosen it shows a button that opens Settings, and no weather", () => {
  let opened = 0;
  const onOpen = () => opened++;
  window.addEventListener(OPEN_SETTINGS_EVENT, onOpen);
  try {
    // Even stale London data in the cache must not show.
    renderWithConfig(sampleWeather, "");
    expect(screen.queryByText("9°")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Set your city to see the weather" }));
    expect(opened).toBe(1);
  } finally {
    window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen);
  }
});

test("a long geocoder label shows only its first part, with the full label as a title", () => {
  const full = "Lisbon, Lisbon District, Portugal";
  renderWithConfig(
    {
      weather: {
        ...(sampleWeather.weather as NonNullable<WeatherState["weather"]>),
        location: full,
      },
    },
    full,
  );
  const short = screen.getByText("Lisbon");
  expect(short.getAttribute("title")).toBe(full);
  expect(screen.queryByText(full)).toBeNull();
});

test("a stale no_location status does not hide the weather once a city is set", () => {
  renderWithConfig({ ...sampleWeather, status: "no_location" } as WeatherState, "Zürich");
  expect(screen.getByText("9°")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Set your city to see the weather" })).toBeNull();
});

test("right after a city is picked, a stale no_location cache shows Loading, not unavailable", () => {
  renderWithConfig(
    { weather: null, status: "no_location" } as unknown as WeatherState,
    "Lisbon, Portugal",
  );
  expect(screen.getByText("Loading…")).toBeTruthy();
  expect(screen.queryByText("Weather unavailable")).toBeNull();
});
