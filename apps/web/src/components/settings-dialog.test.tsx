import { afterAll, afterEach, beforeAll, expect, mock, test } from "bun:test";
import type { PortyxConfig } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SettingsDialog } from "@web/components/settings-dialog";

afterEach(cleanup);

// Stub fetch so wallpaper queries don't throw; we spy on PATCH calls.
const fetchStub = mock((url: string, _opts?: RequestInit) => {
  if (String(url).endsWith("/api/wallpapers")) {
    return Promise.resolve(
      new Response(JSON.stringify({ dir: null, wallpapers: [], error: null }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  }
  return Promise.resolve(
    new Response(JSON.stringify(defaultConfig), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
});
const origFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = fetchStub as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = origFetch;
});

const defaultConfig: PortyxConfig = {
  services: [],
  shortcuts: [],
  settings: {
    theme: "dark",
    showShortcutLabels: true,
    showClockSweep: true,
    accentColor: null,
    backupDir: null,
    displayName: "testuser",
    wallpaper: null,
    wallpapersDir: null,
    background: { mode: "gradient", gradient: "midnight", color: "#0b0d12" },
    location: { lat: 51.5074, lon: -0.1278, label: "London" },
    intervals: { services: 5000, nowPlaying: 2000, weather: 900000 },
    gateway: { baseUrl: "http://localhost:8787" },
    overlayOpacity: 1,
    searchHistory: true,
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
  expect(screen.getByText("Background")).toBeTruthy();
  expect(screen.getByText(/Weather Location/i)).toBeTruthy();
  // Intervals + Gateway are inside the collapsed Advanced accordion.
  expect(screen.getByText(/Advanced/i)).toBeTruthy();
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

function openAdvanced() {
  fireEvent.click(screen.getByText(/Advanced/i));
}

test("intervals form shows values in seconds from config", () => {
  renderDialog();
  openAdvanced();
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
  openAdvanced();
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

test("location form rejects non-numeric lat — no PATCH is sent", () => {
  fetchStub.mockClear();
  renderDialog();

  const latInput = screen.getByLabelText<HTMLInputElement>("Latitude");
  fireEvent.change(latInput, { target: { value: "not-a-number" } });
  const form = latInput.closest("form");
  expect(form).toBeTruthy();
  fireEvent.submit(form as HTMLFormElement);

  const patchCalls = fetchStub.mock.calls.filter(
    ([, opts]) => (opts as RequestInit | undefined)?.method === "PATCH",
  );
  expect(patchCalls).toHaveLength(0);
});

test("intervals form rejects below-floor values — no PATCH is sent", () => {
  fetchStub.mockClear();
  renderDialog();
  openAdvanced();

  const svcInput = screen.getByLabelText<HTMLInputElement>("Services (s)");
  // 0.5s = 500ms, below the 1s floor.
  fireEvent.change(svcInput, { target: { value: "0.5" } });
  const form = svcInput.closest("form");
  expect(form).toBeTruthy();
  fireEvent.submit(form as HTMLFormElement);

  const patchCalls = fetchStub.mock.calls.filter(
    ([, opts]) => (opts as RequestInit | undefined)?.method === "PATCH",
  );
  expect(patchCalls).toHaveLength(0);
});

test("intervals form rejects above-ceiling hot-loop values — no PATCH is sent", () => {
  fetchStub.mockClear();
  renderDialog();
  openAdvanced();

  const npInput = screen.getByLabelText<HTMLInputElement>("Now Playing (s)");
  // 600s = 10min, above the 5min (300s) ceiling for the hot loops.
  fireEvent.change(npInput, { target: { value: "600" } });
  const form = npInput.closest("form");
  fireEvent.submit(form as HTMLFormElement);

  const patchCalls = fetchStub.mock.calls.filter(
    ([, opts]) => (opts as RequestInit | undefined)?.method === "PATCH",
  );
  expect(patchCalls).toHaveLength(0);
});
