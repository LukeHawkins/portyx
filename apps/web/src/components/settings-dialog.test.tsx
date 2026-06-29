import { afterEach, expect, mock, test } from "bun:test";
import type { PortyxConfig } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SettingsDialog } from "@web/components/settings-dialog";

afterEach(cleanup);

const defaultConfig: PortyxConfig = {
  services: [],
  shortcuts: [],
  settings: {
    theme: "dark",
    wallpaper: null,
    location: { lat: 51.5074, lon: -0.1278, label: "London" },
    intervals: { services: 5000, nowPlaying: 2000, weather: 900000 },
    gateway: { baseUrl: "http://localhost:8787" },
  },
};

function renderDialog(onClose = () => {}, config = defaultConfig) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData<PortyxConfig>(["config"], config);
  render(
    <QueryClientProvider client={queryClient}>
      <SettingsDialog onClose={onClose} />
    </QueryClientProvider>,
  );
  return queryClient;
}

test("renders all settings sections with a close button", () => {
  renderDialog();
  expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();
  expect(screen.getByLabelText("Close settings")).toBeTruthy();
  expect(screen.getByText(/Wallpaper/i)).toBeTruthy();
  expect(screen.getByText(/Weather Location/i)).toBeTruthy();
  expect(screen.getByText(/Refresh Intervals/i)).toBeTruthy();
  expect(screen.getByText(/LLM Gateway/i)).toBeTruthy();
});

test("location form is pre-filled from config", () => {
  renderDialog();
  const labelInput = screen.getByLabelText<HTMLInputElement>("Label");
  const latInput = screen.getByLabelText<HTMLInputElement>("Latitude");
  const lonInput = screen.getByLabelText<HTMLInputElement>("Longitude");
  expect(labelInput.value).toBe("London");
  expect(latInput.value).toBe("51.5074");
  expect(lonInput.value).toBe("-0.1278");
});

test("intervals form shows values in seconds from config", () => {
  renderDialog();
  const svcInput = screen.getByLabelText<HTMLInputElement>("Services (s)");
  const npInput = screen.getByLabelText<HTMLInputElement>("Now Playing (s)");
  const wxInput = screen.getByLabelText<HTMLInputElement>("Weather (s)");
  // Config stores ms, form shows seconds.
  expect(svcInput.value).toBe("5");
  expect(npInput.value).toBe("2");
  expect(wxInput.value).toBe("900");
});

test("gateway form is pre-filled from config", () => {
  renderDialog();
  const urlInput = screen.getByLabelText<HTMLInputElement>("Base URL");
  expect(urlInput.value).toBe("http://localhost:8787");
});

test("close button calls onClose", () => {
  const onClose = mock(() => {});
  renderDialog(onClose);
  fireEvent.click(screen.getByLabelText("Close settings"));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("Escape key calls onClose", () => {
  const onClose = mock(() => {});
  renderDialog(onClose);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
});
