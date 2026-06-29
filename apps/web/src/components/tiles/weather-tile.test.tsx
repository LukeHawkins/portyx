import { afterEach, expect, test } from "bun:test";
import type { WeatherState } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { WeatherTile } from "@web/components/tiles/weather-tile";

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
  expect(screen.getAllByText("3°")).toBeTruthy();  // Math.round(3.2)
  expect(screen.getAllByText("8°")).toBeTruthy();  // Math.round(8.0)
  expect(screen.getAllByText("2°")).toBeTruthy();  // Math.round(2.1)
});

test("shows the empty state when weather is null", () => {
  renderWith({ weather: null });
  expect(screen.getByText("Weather unavailable")).toBeTruthy();
});
