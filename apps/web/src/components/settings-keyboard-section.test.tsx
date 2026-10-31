import { afterAll, afterEach, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { KeyboardSection } from "@web/components/settings-keyboard-section";

afterEach(cleanup);

let current: string[] = [];
let calls: { method: string; body?: unknown }[] = [];
const origFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = mock((_url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (method === "PATCH") {
      current = (JSON.parse(String(init?.body)) as { tabPriority: string[] }).tabPriority;
    }
    return Promise.resolve(new Response(JSON.stringify({ settings: { tabPriority: current } })));
  }) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = origFetch;
});
beforeEach(() => {
  calls = [];
});

function setup(tabPriority: string[]) {
  current = tabPriority;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(["config"], { settings: { tabPriority } });
  render(
    <QueryClientProvider client={queryClient}>
      <KeyboardSection />
    </QueryClientProvider>,
  );
}

const patches = () => calls.filter((c) => c.method === "PATCH");
const btn = (name: string) => screen.getByRole("button", { name });

test("renders the list in order with the help line", () => {
  setup(["shortcuts", "search"]);
  const rows = screen.getAllByRole("listitem").map((li) => li.textContent);
  expect(rows[0]).toContain("Shortcuts");
  expect(rows[1]).toContain("Search");
  expect(rows).toHaveLength(2);
  expect(
    screen.getByText(
      "These areas get the first Tab stops, in this order. Everything else follows in page order.",
    ),
  ).toBeTruthy();
});

test("move up sends the swapped order", async () => {
  setup(["search", "quick-launch", "shortcuts"]);
  fireEvent.click(btn("Move up Quick Launch"));
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0].body).toEqual({ tabPriority: ["quick-launch", "search", "shortcuts"] });
});

test("move down sends the swapped order", async () => {
  setup(["search", "quick-launch", "shortcuts"]);
  fireEvent.click(btn("Move down Search"));
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0].body).toEqual({ tabPriority: ["quick-launch", "search", "shortcuts"] });
});

test("the first row cannot move up and the last cannot move down", () => {
  setup(["search", "shortcuts"]);
  expect((btn("Move up Search") as HTMLButtonElement).disabled).toBe(true);
  expect((btn("Move down Shortcuts") as HTMLButtonElement).disabled).toBe(true);
});

test("remove sends the list without that area", async () => {
  setup(["search", "quick-launch", "shortcuts"]);
  fireEvent.click(btn("Remove Quick Launch"));
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0].body).toEqual({ tabPriority: ["search", "shortcuts"] });
});

test("add appends the chosen area", async () => {
  setup(["search"]);
  fireEvent.change(screen.getByLabelText("Add area"), { target: { value: "todos" } });
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0].body).toEqual({ tabPriority: ["search", "todos"] });
});

test("reset restores the default", async () => {
  setup(["weather"]);
  fireEvent.click(btn("Reset to default"));
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0].body).toEqual({ tabPriority: ["search", "quick-launch", "shortcuts"] });
});
