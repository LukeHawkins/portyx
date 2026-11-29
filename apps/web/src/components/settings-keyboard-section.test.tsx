import { afterAll, afterEach, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import { DEFAULT_TAB_PRIORITY, TAB_TARGETS } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { KeyboardSection } from "@web/components/settings-keyboard-section";

afterEach(cleanup);

let current: string[] = [];
let delay = 0;
let calls: { method: string; body?: unknown }[] = [];
const origFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = mock((_url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (method === "PATCH") {
      current = (JSON.parse(String(init?.body)) as { tabPriority: string[] }).tabPriority;
    }
    const res = new Response(JSON.stringify({ settings: { tabPriority: current } }));
    if (delay === 0) return Promise.resolve(res);
    return new Promise((resolve) => setTimeout(() => resolve(res), delay));
  }) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = origFetch;
});
beforeEach(() => {
  calls = [];
  delay = 0;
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

const settle = () => new Promise((r) => setTimeout(r, 30));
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
  expect(btn("Move up Search").getAttribute("aria-disabled")).toBe("true");
  expect(btn("Move down Shortcuts").getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(btn("Move up Search"));
  expect(patches()).toHaveLength(0);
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
  setup(["controls"]);
  fireEvent.click(btn("Reset to default"));
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0].body).toEqual({ tabPriority: [...DEFAULT_TAB_PRIORITY] });
});

test("focus follows the moved row to the same button", async () => {
  setup(["search", "quick-launch", "shortcuts", "todos"]);
  btn("Move down Quick Launch").focus();
  fireEvent.click(btn("Move down Quick Launch"));
  await waitFor(() => expect(document.activeElement).toBe(btn("Move down Quick Launch")));
  expect(screen.getAllByRole("listitem")[2].textContent).toContain("Quick Launch");
});

// These two take 2 to 4 s even on an idle machine (many role queries in happy-dom), so the 5 s
// default fails them on a slow CI runner.
const SLOW_TEST_MS = 30_000;

test("at the new edge focus moves to the row's other move button", async () => {
  setup(["search", "quick-launch", "shortcuts"]);
  fireEvent.click(btn("Move down Quick Launch"));
  await waitFor(() => expect(document.activeElement).toBe(btn("Move up Quick Launch")));
  await settle();
  fireEvent.click(btn("Move up Quick Launch"));
  await waitFor(() => expect(patches()).toHaveLength(2));
  await settle();
  fireEvent.click(btn("Move up Quick Launch"));
  await settle();
  await waitFor(() => expect(document.activeElement).toBe(btn("Move down Quick Launch")));
}, SLOW_TEST_MS);

test("buttons stay enabled (focusable) while a save is pending", async () => {
  setup(["search", "quick-launch", "shortcuts"]);
  delay = 150;
  const remove = btn("Remove Search");
  remove.focus();
  fireEvent.click(remove);
  await waitFor(() => expect(remove.getAttribute("aria-disabled")).toBe("true"));
  expect(remove.hasAttribute("disabled")).toBe(false);
  expect(document.activeElement).toBe(remove);
  await waitFor(() => expect(patches()).toHaveLength(1));
});

test("after Remove, focus moves to the next row's Remove button", async () => {
  setup(["search", "quick-launch", "shortcuts"]);
  btn("Remove Quick Launch").focus();
  fireEvent.click(btn("Remove Quick Launch"));
  await waitFor(() =>
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove Shortcuts"),
  );
});

test("after Remove of the last row, focus moves to the previous row", async () => {
  setup(["search", "quick-launch", "shortcuts"]);
  btn("Remove Shortcuts").focus();
  fireEvent.click(btn("Remove Shortcuts"));
  await waitFor(() =>
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove Quick Launch"),
  );
});

test("after Remove of the only row, focus moves to the Add control", async () => {
  setup(["search"]);
  btn("Remove Search").focus();
  fireEvent.click(btn("Remove Search"));
  await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Add area"));
});

test("an Add that uses the last option moves focus to the added row", async () => {
  const all = [...TAB_TARGETS];
  const last = all[all.length - 1] as string;
  setup(all.slice(0, -1));
  screen.getByLabelText("Add area").focus();
  fireEvent.change(screen.getByLabelText("Add area"), { target: { value: last } });
  await waitFor(() => expect(screen.queryByLabelText("Add area")).toBeNull());
  const remove = screen
    .getAllByRole("button")
    .find((b) => b.getAttribute("aria-label")?.startsWith("Remove"));
  expect(remove).toBeTruthy();
  const rows = screen.getAllByRole("listitem");
  expect(rows[rows.length - 1]?.contains(document.activeElement)).toBe(true);
}, SLOW_TEST_MS);
