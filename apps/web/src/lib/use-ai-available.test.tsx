import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { aiAvailableNow, setAiAvailableOverride, useAiAvailable } from "@web/lib/use-ai-available";
import { Component, type ReactNode } from "react";

const origFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = origFetch;
  setAiAvailableOverride(null);
  cleanup();
});

function stubStatus(available: boolean) {
  const fetchMock = mock(
    async (_url: string) =>
      new Response(JSON.stringify({ available, tokenSet: available, baseUrl: "" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
  );
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

function setup() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, ...renderHook(() => useAiAvailable(), { wrapper }) };
}

test("useAiAvailable is false until the status loads, then follows `available`", async () => {
  const fetchMock = stubStatus(true);
  const { result } = setup();
  expect(result.current).toBe(false);
  await waitFor(() => expect(result.current).toBe(true));
  expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/ai/status");
  expect(aiAvailableNow()).toBe(true);
});

test("useAiAvailable stays false when the daemon reports no token", async () => {
  const fetchMock = stubStatus(false);
  const { result } = setup();
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  await waitFor(() => expect(result.current).toBe(false));
  expect(aiAvailableNow()).toBe(false);
});

test("invalidating ai-status flips the answer", async () => {
  stubStatus(false);
  const { result, queryClient } = setup();
  await waitFor(() => expect(queryClient.getQueryData(["ai-status"])).toBeTruthy());
  expect(result.current).toBe(false);
  stubStatus(true);
  await queryClient.invalidateQueries({ queryKey: ["ai-status"] });
  await waitFor(() => expect(result.current).toBe(true));
});

test("the test override wins and skips the status request", () => {
  const fetchMock = stubStatus(true);
  setAiAvailableOverride(false);
  const { result } = setup();
  expect(result.current).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("a render that React discards does not leak into aiAvailableNow", async () => {
  // Start from a known "false" (the module value outlives earlier tests).
  stubStatus(false);
  const first = setup();
  await waitFor(() => expect(first.queryClient.getQueryData(["ai-status"])).toBeTruthy());
  cleanup();
  expect(aiAvailableNow()).toBe(false);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await queryClient.prefetchQuery({
    queryKey: ["ai-status"],
    queryFn: async () => ({ available: true, tokenSet: true, baseUrl: "" }),
  });
  function Throws(): never {
    useAiAvailable();
    throw new Error("render discarded");
  }
  class Catch extends Component<{ children: ReactNode }, { failed: boolean }> {
    state = { failed: false };
    static getDerivedStateFromError() {
      return { failed: true };
    }
    render() {
      return this.state.failed ? null : this.props.children;
    }
  }
  const err = spyOn(console, "error").mockImplementation(() => {});
  render(
    <QueryClientProvider client={queryClient}>
      <Catch>
        <Throws />
      </Catch>
    </QueryClientProvider>,
  );
  err.mockRestore();
  expect(aiAvailableNow()).toBe(false);
});
