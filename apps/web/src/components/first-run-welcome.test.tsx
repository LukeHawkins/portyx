import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { DEFAULT_BACKGROUND, type PortyxConfig } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FirstRunWelcome } from "@web/components/first-run-welcome";

const origFetch = globalThis.fetch;
let calls: Array<{ url: string; method: string; body: unknown }> = [];
let current: PortyxConfig;

function config(over: Record<string, unknown> = {}): PortyxConfig {
  return {
    services: [],
    shortcuts: [],
    settings: {
      displayName: "Sam",
      background: { ...DEFAULT_BACKGROUND, lightGradient: "mist" },
      location: { lat: 0, lon: 0, label: "Unset", auto: false },
      onboarded: false,
      ...over,
    },
  } as unknown as PortyxConfig;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  calls = [];
  current = config();
  globalThis.fetch = mock((url: string, opts?: RequestInit) => {
    const method = opts?.method ?? "GET";
    const body = opts?.body ? JSON.parse(String(opts.body)) : undefined;
    calls.push({ url: String(url), method, body });
    if (String(url).startsWith("/api/location/search")) {
      return Promise.resolve(
        json({ results: [{ label: "Lisbon, Portugal", lat: 38.72, lon: -9.14 }] }),
      );
    }
    if (String(url).endsWith("/detect-location")) {
      current = config({ location: { lat: 1, lon: 2, label: "Detected", auto: true } });
      return Promise.resolve(json(current));
    }
    if (method === "PATCH") {
      const s = current.settings as unknown as Record<string, unknown>;
      current = {
        ...current,
        settings: { ...s, ...(body as object) },
      } as unknown as PortyxConfig;
      if ((body as { location?: object }).location) {
        (current.settings as unknown as { location: object }).location = {
          ...(s.location as object),
          ...(body as { location: object }).location,
        };
      }
      return Promise.resolve(json(current));
    }
    return Promise.resolve(json(current));
  }) as never;
});
afterEach(() => {
  cleanup();
  globalThis.fetch = origFetch;
});

function renderCard(c: PortyxConfig = current) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  qc.setQueryData(["config"], c);
  return render(
    <QueryClientProvider client={qc}>
      <FirstRunWelcome />
    </QueryClientProvider>,
  );
}
/** Poll until the card is gone. (RTL waitFor on a removed dialog is very slow in happy-dom.) */
async function gone() {
  for (let i = 0; i < 40 && screen.queryByText("Welcome to Portyx"); i++) {
    await new Promise((r) => setTimeout(r, 25));
  }
  expect(screen.queryByText("Welcome to Portyx")).toBeNull();
}
const patches = () => calls.filter((c) => c.method === "PATCH");

test("shows nothing when onboarded is true or absent", () => {
  renderCard(config({ onboarded: true }));
  expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
  cleanup();
  renderCard(config({ onboarded: undefined }));
  expect(screen.queryByText("Welcome to Portyx")).toBeNull();
});

test("shows the card on a fresh install with the name prefilled and sends no IP lookup", () => {
  renderCard();
  expect(screen.getByText("Welcome to Portyx")).toBeTruthy();
  expect((screen.getByLabelText("Your name") as HTMLInputElement).value).toBe("Sam");
  expect(screen.getByText(/Sends one request to an IP lookup service/)).toBeTruthy();
  expect(calls.some((c) => c.url.endsWith("/detect-location"))).toBe(false);
});

test("city search lists results and picking one saves the location", async () => {
  renderCard();
  fireEvent.change(screen.getByLabelText("Search for a city"), { target: { value: "Lisb" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.click(await screen.findByRole("button", { name: "Lisbon, Portugal" }));
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0].body).toEqual({
    location: { label: "Lisbon, Portugal", lat: 38.72, lon: -9.14, auto: false },
  });
});

test("a too-short search shows an inline alert and sends no request", () => {
  renderCard();
  fireEvent.change(screen.getByLabelText("Search for a city"), { target: { value: "a" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect(screen.getByRole("alert").textContent).toContain("at least 2 letters");
  expect(calls.some((c) => c.url.startsWith("/api/location/search"))).toBe(false);
});

test("Detect my location runs the IP lookup once and leaves auto off", async () => {
  renderCard();
  fireEvent.click(screen.getByRole("button", { name: "Detect my location" }));
  await waitFor(() => expect(screen.getByText("Detected")).toBeTruthy());
  expect(calls.filter((c) => c.url.endsWith("/detect-location"))).toHaveLength(1);
  expect(patches()[0].body).toEqual({ location: { auto: false } });
});

test("a background swatch saves the gradient and unpairs the light gradient", async () => {
  renderCard();
  fireEvent.click(screen.getByRole("button", { name: "Dusk gradient" }));
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0].body).toEqual({
    background: { mode: "gradient", gradient: "dusk", lightGradient: null },
  });
});

test("Skip PATCHes onboarded true only and closes the card", async () => {
  renderCard();
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  await gone();
  expect(patches()).toHaveLength(1);
  expect(patches()[0].body).toEqual({ onboarded: true });
});

test("Done saves a changed name with onboarded true", async () => {
  renderCard();
  fireEvent.change(screen.getByLabelText("Your name"), { target: { value: " Alex " } });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await gone();
  expect(patches()[0].body).toEqual({ onboarded: true, displayName: "Alex" });
});

test("Add your first shortcut saves, closes, then fires portyx:add-shortcut", async () => {
  const heard = mock(() => {});
  window.addEventListener("portyx:add-shortcut", heard);
  try {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Add your first shortcut" }));
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Welcome to Portyx")).toBeNull();
    expect(patches()[0].body).toEqual({ onboarded: true });
  } finally {
    window.removeEventListener("portyx:add-shortcut", heard);
  }
});

test("a failed save keeps the card open and shows an inline alert", async () => {
  renderCard();
  globalThis.fetch = mock(() => Promise.resolve(json({ error: "Disk is full" }, 500))) as never;
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Disk is full");
  expect(screen.getByText("Welcome to Portyx")).toBeTruthy();
});
