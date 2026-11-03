import { afterEach, expect, test } from "bun:test";
import type { TodoItem, TodosResponse } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TodoTile } from "@web/components/tiles/todo-tile";

// RTL's auto-cleanup doesn't fire under bun:test, so unmount between tests
// ourselves — otherwise each render's rows pile up in the shared DOM.
afterEach(cleanup);

function renderWith(
  todos: TodoItem[],
  extraSettings: Record<string, unknown> = {},
  sync?: TodosResponse["sync"],
) {
  const queryClient = new QueryClient({
    // staleTime keeps the seeded snapshot from triggering a background fetch.
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData<TodosResponse>(["todos"], { todos, sync });
  queryClient.setQueryData(["config"], { settings: extraSettings });
  render(
    <QueryClientProvider client={queryClient}>
      <TodoTile />
    </QueryClientProvider>,
  );
}

function todo(partial: Partial<TodoItem> & { title: string; id: string }): TodoItem {
  return { completed: false, createdAt: 0, ...partial };
}

test("renders the add button and hides completed items", () => {
  renderWith([
    todo({ id: "a", title: "Buy milk", createdAt: 1 }),
    todo({ id: "b", title: "Call dentist", createdAt: 2, completed: true }),
  ]);

  expect(screen.getByLabelText("Add to-do")).toBeTruthy();
  expect(screen.getByText("Buy milk")).toBeTruthy();
  // Completed items are not shown.
  expect(screen.queryByText("Call dentist")).toBeNull();
});

test("completed items are hidden, falling back to the empty state", () => {
  renderWith([todo({ id: "a", title: "done", completed: true })]);
  expect(screen.queryByText("done")).toBeNull();
  expect(screen.getByText(/Nothing to do/)).toBeTruthy();
});

test("an open item offers to be completed", () => {
  renderWith([todo({ id: "a", title: "open" })]);
  expect(screen.getByLabelText("Mark as done")).toBeTruthy();
  expect(screen.queryByText("all clear")).toBeNull(); // there's still an open item
});

test("surfaces sync state: a spinner while pending, an amber dot on error", () => {
  renderWith([
    todo({ id: "a", title: "syncing", pending: true }),
    todo({ id: "b", title: "failed", pending: true, error: true, createdAt: 1 }),
  ], {}, "reminders");
  expect(screen.getByLabelText("Syncing")).toBeTruthy();
  expect(screen.getByLabelText("Sync failed")).toBeTruthy();
});

test("each row has a delete control", () => {
  renderWith([todo({ id: "a", title: "task" })]);
  expect(screen.getByLabelText("Delete to-do")).toBeTruthy();
});

test("shows the empty state when there are no to-dos", () => {
  renderWith([]);
  expect(screen.getByText(/Nothing to do/)).toBeTruthy();
});

test("controls take their Tab slot from settings.tabPriority, or 0 when not listed", () => {
  const items = [todo({ id: "a", title: "Buy milk", createdAt: 1 })];
  renderWith(items, { tabPriority: ["todos"] });
  for (const label of ["Add to-do", "Mark as done", "Delete to-do"]) {
    expect(screen.getByLabelText(label).tabIndex).toBe(1);
  }
  cleanup();
  renderWith(items, { tabPriority: ["search"] });
  for (const label of ["Add to-do", "Mark as done", "Delete to-do"]) {
    expect(screen.getByLabelText(label).tabIndex).toBe(0);
  }
});

test("controls stay focusable while busy: aria-disabled, never disabled", async () => {
  const origFetch = globalThis.fetch;
  // The request never settles, so the row stays busy.
  globalThis.fetch = (() => new Promise(() => {})) as unknown as typeof fetch;
  try {
    renderWith([todo({ id: "a", title: "Buy milk", createdAt: 1 })]);
    const done = screen.getByLabelText("Mark as done");
    done.focus();
    fireEvent.click(done);
    await waitFor(() => expect(done.getAttribute("aria-disabled")).toBe("true"));
    expect(done.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(done);
  } finally {
    globalThis.fetch = origFetch;
  }
});

// --- sync state, empty action, add flow ---

test("no spinner or failure dot unless Apple Reminders sync is on", () => {
  const items = [todo({ id: "a", title: "x", pending: true, error: true })];
  renderWith(items, {}, "local");
  expect(screen.queryByLabelText("Syncing")).toBeNull();
  expect(screen.queryByLabelText("Sync failed")).toBeNull();
  cleanup();
  renderWith(items, {}, "unavailable");
  expect(screen.queryByLabelText("Sync failed")).toBeNull();
});

test("local and unavailable sync show one quiet line", () => {
  renderWith([], {}, "local");
  expect(screen.getByText("Local only: Apple Reminders sync is off")).toBeTruthy();
  cleanup();
  renderWith([], {}, "unavailable");
  expect(screen.getByText("Local only: Apple Reminders sync is unavailable")).toBeTruthy();
  cleanup();
  renderWith([], {}, "reminders");
  expect(screen.queryByText(/Local only/)).toBeNull();
});

test("the empty state has an Add a to-do button that opens the form", () => {
  renderWith([]);
  fireEvent.click(screen.getByRole("button", { name: "Add a to-do" }));
  expect(screen.getByLabelText("To-do title")).toBeTruthy();
});

test("after Enter adds an item, the input is cleared and keeps focus for the next one", async () => {
  const origFetch = globalThis.fetch;
  const bodies: unknown[] = [];
  globalThis.fetch = ((_url: string, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return Promise.resolve(new Response(JSON.stringify({ todos: [] }), { status: 200 }));
  }) as unknown as typeof fetch;
  try {
    renderWith([]);
    fireEvent.click(screen.getByLabelText("Add to-do"));
    const input = screen.getByLabelText<HTMLInputElement>("To-do title");
    fireEvent.change(input, { target: { value: "Call the dentist" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    await waitFor(() => expect(bodies).toEqual([{ title: "Call the dentist" }]));
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>("To-do title").value).toBe(""));
    expect(document.activeElement).toBe(screen.getByLabelText("To-do title"));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("a fast double submit adds the to-do once", async () => {
  const origFetch = globalThis.fetch;
  const bodies: unknown[] = [];
  globalThis.fetch = ((_url: string, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return new Promise<Response>((resolve) =>
      setTimeout(() => resolve(new Response(JSON.stringify({ todos: [] }), { status: 200 })), 50),
    );
  }) as unknown as typeof fetch;
  try {
    renderWith([]);
    fireEvent.click(screen.getByLabelText("Add to-do"));
    const input = screen.getByLabelText<HTMLInputElement>("To-do title");
    fireEvent.change(input, { target: { value: "Call the dentist" } });
    const form = input.closest("form") as HTMLFormElement;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>("To-do title").value).toBe(""));
    expect(bodies).toEqual([{ title: "Call the dentist" }]);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("a failed add keeps the typed text and shows the error inline", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = (() =>
    Promise.resolve(new Response(JSON.stringify({ error: "Reminders is locked" }), { status: 500 }))) as unknown as typeof fetch;
  try {
    renderWith([]);
    fireEvent.click(screen.getByLabelText("Add to-do"));
    const input = screen.getByLabelText<HTMLInputElement>("To-do title");
    fireEvent.change(input, { target: { value: "Call the dentist" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByLabelText<HTMLInputElement>("To-do title").value).toBe("Call the dentist");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("while a save runs the Add button reads Adding… and the input is read-only", async () => {
  const origFetch = globalThis.fetch;
  let release: () => void = () => {};
  globalThis.fetch = (() =>
    new Promise<Response>((resolve) => {
      release = () => resolve(new Response(JSON.stringify({ todos: [] }), { status: 200 }));
    })) as unknown as typeof fetch;
  try {
    renderWith([]);
    fireEvent.click(screen.getByLabelText("Add to-do"));
    const input = screen.getByLabelText<HTMLInputElement>("To-do title");
    fireEvent.change(input, { target: { value: "A" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    const button = await screen.findByRole("button", { name: "Adding…" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(input.readOnly).toBe(true);
    release();
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeTruthy());
    expect(input.readOnly).toBe(false);
  } finally {
    globalThis.fetch = origFetch;
  }
});
