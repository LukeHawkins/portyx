import { afterAll, afterEach, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SettingsSearchSection } from "@web/components/settings-search-section";

afterEach(cleanup);

let current = true;
let calls: { method: string; body?: unknown }[] = [];
const origFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = mock((_url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (method === "PATCH") {
      current = (JSON.parse(String(init?.body)) as { searchHistory: boolean }).searchHistory;
    }
    if (method === "DELETE") return Promise.resolve(new Response(null, { status: 204 }));
    return Promise.resolve(new Response(JSON.stringify({ settings: { searchHistory: current } })));
  }) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = origFetch;
});
beforeEach(() => {
  calls = [];
});

function setup(searchHistory: boolean) {
  current = searchHistory;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(["config"], { settings: { searchHistory } });
  queryClient.setQueryData(["history"], { entries: [] });
  render(
    <QueryClientProvider client={queryClient}>
      <SettingsSearchSection />
    </QueryClientProvider>,
  );
  return queryClient;
}

const toggle = () => screen.getByRole("button", { name: /Remember what I open and search/ });
const patches = () => calls.filter((c) => c.method === "PATCH");

test("turning off asks first, then saves searchHistory false and drops cached history", async () => {
  const queryClient = setup(true);
  expect(screen.getByText(/It never reads your browser history/)).toBeTruthy();
  fireEvent.click(toggle());
  expect(screen.getByText("Turning this off deletes what portyx remembered.")).toBeTruthy();
  expect(patches()).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0].body).toEqual({ searchHistory: false });
  await waitFor(() => expect(queryClient.getQueryData(["history"])).toBeUndefined());
  await waitFor(() => expect(screen.queryByText("Clear search history")).toBeNull());
});

test("cancelling the confirmation sends nothing", () => {
  setup(true);
  fireEvent.click(toggle());
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(patches()).toHaveLength(0);
  expect(screen.getByText("Clear search history")).toBeTruthy();
});

test("turning on saves immediately, without a confirmation", async () => {
  setup(false);
  expect(screen.queryByText("Clear search history")).toBeNull();
  fireEvent.click(toggle());
  expect(screen.queryByText("Turning this off deletes what portyx remembered.")).toBeNull();
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0].body).toEqual({ searchHistory: true });
  await waitFor(() => expect(screen.getByText("Clear search history")).toBeTruthy());
});

test("the clear button sends DELETE", async () => {
  setup(true);
  fireEvent.click(screen.getByText("Clear search history"));
  await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
});
