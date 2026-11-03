import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import type { PortyxConfig } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SettingsLocationSection } from "@web/components/settings-location-section";

const origFetch = globalThis.fetch;
let calls: Array<{ url: string; method: string; body: unknown }> = [];
let searchResponse: () => Response;
let invalidated: unknown[] = [];

const config = {
  services: [],
  shortcuts: [],
  settings: { location: { lat: 51.5, lon: -0.12, label: "London", auto: false } },
} as unknown as PortyxConfig;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  calls = [];
  invalidated = [];
  searchResponse = () => json({ results: [{ label: "Lisbon, Portugal", lat: 38.72, lon: -9.14 }] });
  globalThis.fetch = mock((url: string, opts?: RequestInit) => {
    const method = opts?.method ?? "GET";
    calls.push({
      url: String(url),
      method,
      body: opts?.body ? JSON.parse(String(opts.body)) : null,
    });
    if (String(url).startsWith("/api/location/search")) return Promise.resolve(searchResponse());
    if (String(url).endsWith("/detect-location")) {
      return Promise.resolve(
        json({
          ...config,
          settings: { location: { lat: 1, lon: 2, label: "Detected", auto: true } },
        }),
      );
    }
    return Promise.resolve(json(config));
  }) as never;
});
afterEach(() => {
  cleanup();
  globalThis.fetch = origFetch;
});

function renderSection() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const orig = qc.invalidateQueries.bind(qc);
  qc.invalidateQueries = ((f: { queryKey?: unknown }) => {
    invalidated.push(f?.queryKey);
    return orig(f as never);
  }) as never;
  render(
    <QueryClientProvider client={qc}>
      <SettingsLocationSection configData={config} />
    </QueryClientProvider>,
  );
}
const patches = () => calls.filter((c) => c.method === "PATCH");

test("city search is the main path: pick a result to save it and refresh the weather", async () => {
  renderSection();
  fireEvent.change(screen.getByLabelText("Search for a city"), { target: { value: "Lisbon" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.click(await screen.findByRole("button", { name: "Lisbon, Portugal" }));
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0].body).toEqual({
    location: { label: "Lisbon, Portugal", lat: 38.72, lon: -9.14, auto: false },
  });
  await waitFor(() => expect(invalidated).toContainEqual(["weather"]));
});

test("a failed search shows an inline alert", async () => {
  searchResponse = () => json({ error: "Place search is unavailable" }, 502);
  renderSection();
  fireEvent.change(screen.getByLabelText("Search for a city"), { target: { value: "Lisbon" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Place search is unavailable");
});

test("no results shows a plain message", async () => {
  searchResponse = () => json({ results: [] });
  renderSection();
  fireEvent.change(screen.getByLabelText("Search for a city"), { target: { value: "Zzzz" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect(await screen.findByText(/No places found/)).toBeTruthy();
});

test("coordinates sit under Enter coordinates and out-of-range values show an alert", () => {
  renderSection();
  expect(screen.getByText("Enter coordinates").tagName).toBe("SUMMARY");
  fireEvent.change(screen.getByLabelText("Latitude"), { target: { value: "120" } });
  expect(screen.getByRole("alert").textContent).toContain("-90 to 90");
  expect(patches()).toHaveLength(0);
});

test("the auto-detect toggle has the plain IP wording and runs one lookup when switched on", async () => {
  renderSection();
  const toggle = screen.getByRole("button", {
    name: "Keep my location up to date from my IP address (sends one request at each start)",
  });
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  expect(calls.some((c) => c.url.endsWith("/detect-location"))).toBe(false);
  fireEvent.click(toggle);
  await waitFor(() =>
    expect(calls.filter((c) => c.url.endsWith("/detect-location"))).toHaveLength(1),
  );
  await waitFor(() =>
    expect((screen.getByLabelText("Label") as HTMLInputElement).value).toBe("Detected"),
  );
});

test("the Search button uses aria-disabled and ignores clicks while searching", async () => {
  let release: (r: Response) => void = () => {};
  searchResponse = () => json({ results: [] });
  const base = globalThis.fetch;
  let searches = 0;
  globalThis.fetch = mock((url: string, opts?: RequestInit) => {
    if (String(url).startsWith("/api/location/search")) {
      searches++;
      return new Promise<Response>((r) => {
        release = r;
      });
    }
    return (base as typeof fetch)(url, opts);
  }) as never;
  renderSection();
  fireEvent.change(screen.getByLabelText("Search for a city"), { target: { value: "Lisbon" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  const busy = await screen.findByRole("button", { name: "Searching…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  expect((busy as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(busy);
  expect(searches).toBe(1);
  release(json({ results: [] }));
});

test("the result list collapses after a pick", async () => {
  renderSection();
  fireEvent.change(screen.getByLabelText("Search for a city"), { target: { value: "Lisbon" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.click(await screen.findByRole("button", { name: "Lisbon, Portugal" }));
  await waitFor(() => expect(screen.queryByLabelText("Search results")).toBeNull());
});

test("a failed city save shows the result list again", async () => {
  const base = globalThis.fetch;
  globalThis.fetch = mock((url: string, opts?: RequestInit) => {
    if ((opts?.method ?? "GET") === "PATCH")
      return Promise.resolve(json({ error: "Disk is read-only" }, 500));
    return (base as unknown as (u: string, o?: RequestInit) => Promise<Response>)(url, opts);
  }) as never;
  renderSection();
  fireEvent.change(screen.getByLabelText("Search for a city"), { target: { value: "Lisbon" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.click(await screen.findByRole("button", { name: "Lisbon, Portugal" }));
  await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
  expect(screen.getByLabelText("Search results")).toBeTruthy();
});
