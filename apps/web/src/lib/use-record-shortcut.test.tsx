import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRecordShortcut } from "./use-record-shortcut";

afterEach(cleanup);

const origFetch = globalThis.fetch;
let posts = 0;
beforeEach(() => {
  posts = 0;
  globalThis.fetch = mock(() => {
    posts++;
    return Promise.resolve(new Response(null, { status: 204 }));
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = origFetch;
});

function Probe() {
  const { anchorProps } = useRecordShortcut();
  return (
    <a href="#x" data-testid="a" {...anchorProps("id1")}>
      x
    </a>
  );
}

function setup(searchHistory: boolean) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(["config"], { settings: { searchHistory } });
  const invalidate = spyOn(queryClient, "invalidateQueries");
  render(
    <QueryClientProvider client={queryClient}>
      <Probe />
    </QueryClientProvider>,
  );
  return invalidate;
}

test("a Cmd-click or middle-click record refreshes the history query", async () => {
  const invalidate = setup(true);
  fireEvent.click(screen.getByTestId("a"), { metaKey: true });
  await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["history"] }));
  invalidate.mockClear();
  fireEvent(screen.getByTestId("a"), new MouseEvent("auxclick", { button: 1, bubbles: true }));
  await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["history"] }));
  expect(posts).toBe(2);
});

test("nothing is recorded or refreshed while history is off", async () => {
  const invalidate = setup(false);
  fireEvent.click(screen.getByTestId("a"), { metaKey: true });
  await Promise.resolve();
  await Promise.resolve();
  expect(posts).toBe(0);
  expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ["history"] });
});
