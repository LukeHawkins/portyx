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

const patches = () => calls.filter((c) => c.method === "PATCH");
const btn = (name: string) => screen.getByRole("button", { name });
// Never poll `expect(element).toBe(other)` or `expect(element).toBeNull()` in a `waitFor`. While it
// fails, the matcher formats the happy-dom element for its error message, and that costs seconds
// per poll (measured here: about 1.9 s for a failed `toBe(element)`, about 1 s for a failed
// `toBeNull()` on a small tree). A slow runner multiplies it, and one test ran 43 s. A role query
// is cheap (20 calls took 6 ms). So compare strings and booleans in the poll.
const focused = () => document.activeElement?.getAttribute("aria-label");
const idle = (name: string) =>
  screen.getByLabelText(name).getAttribute("aria-disabled") === "false";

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
  await waitFor(() => expect(focused()).toBe("Move down Quick Launch"));
  expect(screen.getAllByRole("listitem")[2].textContent).toContain("Quick Launch");
});

test("at the new edge focus moves to the row's other move button", async () => {
  setup(["search", "quick-launch", "shortcuts"]);
  fireEvent.click(btn("Move down Quick Launch"));
  await waitFor(() => expect(focused()).toBe("Move up Quick Launch"));
  // The save is over when the button is enabled again: a click before that is ignored.
  await waitFor(() => expect(idle("Move up Quick Launch")).toBe(true));
  fireEvent.click(btn("Move up Quick Launch"));
  await waitFor(() => expect(patches()).toHaveLength(2));
  // The new order is on screen (the save is over): Quick Launch is the second row.
  await waitFor(() =>
    expect(screen.getAllByRole("listitem")[1].textContent).toContain("Quick Launch"),
  );
  await waitFor(() => expect(idle("Move up Quick Launch")).toBe(true));
  fireEvent.click(btn("Move up Quick Launch"));
  await waitFor(() => expect(focused()).toBe("Move down Quick Launch"));
});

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
  await waitFor(() => expect(screen.queryByLabelText("Add area") === null).toBe(true));
  const remove = screen
    .getAllByRole("button")
    .find((b) => b.getAttribute("aria-label")?.startsWith("Remove"));
  expect(remove).toBeTruthy();
  const rows = screen.getAllByRole("listitem");
  expect(rows[rows.length - 1]?.contains(document.activeElement)).toBe(true);
});
