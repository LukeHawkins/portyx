import { afterEach, beforeEach, expect, test } from "bun:test";
import type { HealthResponse } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HealthBanner } from "@web/components/health-banner";

const origFetch = globalThis.fetch;
let body: HealthResponse;
let ok = true;

beforeEach(() => {
  ok = true;
  globalThis.fetch = (() =>
    Promise.resolve(
      ok ? new Response(JSON.stringify(body)) : new Response("no", { status: 500 }),
    )) as unknown as typeof fetch;
});
afterEach(() => {
  cleanup();
  globalThis.fetch = origFetch;
});

const health = (warnings: HealthResponse["warnings"]): HealthResponse => ({
  status: "ok",
  service: "portyx-daemon",
  timestamp: "now",
  warnings,
});

function mount() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <HealthBanner />
    </QueryClientProvider>,
  );
}

test("a recovered config shows an alert that names the kept file", async () => {
  body = health([{ code: "config_recovered", message: "x", file: "config.json.damaged-1" }]);
  mount();
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Your settings file was damaged, so portyx started fresh.");
  expect(alert.textContent).toContain("The damaged file was kept as config.json.damaged-1.");
  expect(alert.textContent).toContain("Restore a backup in Settings.");
});

test("a read-only folder shows its own alert, and each alert dismisses alone", async () => {
  body = health([
    { code: "config_recovered", message: "x", file: "a.bak" },
    { code: "config_read_only", message: "y" },
  ]);
  mount();
  await waitFor(() => expect(screen.getAllByRole("alert").length).toBe(2));
  expect(screen.getByText(/the data folder is read-only/)).toBeTruthy();
  fireEvent.click(screen.getAllByRole("button", { name: "Dismiss warning" })[1] as HTMLElement);
  expect(screen.getAllByRole("alert").length).toBe(1);
  expect(screen.queryByText(/read-only/)).toBeNull();
});

test("no warnings and a failed fetch both show nothing", async () => {
  body = health([]);
  mount();
  await new Promise((r) => setTimeout(r, 30));
  expect(screen.queryByRole("alert")).toBeNull();
  cleanup();
  ok = false;
  mount();
  await new Promise((r) => setTimeout(r, 30));
  expect(screen.queryByRole("alert")).toBeNull();
});
