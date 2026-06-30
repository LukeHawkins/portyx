import { afterEach, expect, test } from "bun:test";
import type { TodoItem, TodosResponse } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { TodoTile } from "@web/components/tiles/todo-tile";

// RTL's auto-cleanup doesn't fire under bun:test, so unmount between tests
// ourselves — otherwise each render's rows pile up in the shared DOM.
afterEach(cleanup);

function renderWith(todos: TodoItem[]) {
  const queryClient = new QueryClient({
    // staleTime keeps the seeded snapshot from triggering a background fetch.
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData<TodosResponse>(["todos"], { todos });
  render(
    <QueryClientProvider client={queryClient}>
      <TodoTile />
    </QueryClientProvider>,
  );
}

function todo(partial: Partial<TodoItem> & { title: string; id: string }): TodoItem {
  return { completed: false, createdAt: 0, ...partial };
}

test("renders the add field and an open count", () => {
  renderWith([
    todo({ id: "a", title: "Buy milk", createdAt: 1 }),
    todo({ id: "b", title: "Call dentist", createdAt: 2, completed: true }),
  ]);

  expect(screen.getByLabelText("Add a to-do")).toBeTruthy();
  expect(screen.getByText("Buy milk")).toBeTruthy();
  expect(screen.getByText("Call dentist")).toBeTruthy();
  // One of two is still open.
  expect(screen.getByText("1 open")).toBeTruthy();
});

test("a completed item is struck through and offers to be reopened", () => {
  renderWith([todo({ id: "a", title: "done", completed: true })]);
  expect(screen.getByText("done").className).toContain("line-through");
  expect(screen.getByLabelText("Mark as not done")).toBeTruthy();
});

test("an open item offers to be completed", () => {
  renderWith([todo({ id: "a", title: "open" })]);
  expect(screen.getByLabelText("Mark as done")).toBeTruthy();
  expect(screen.queryByText("all clear")).toBeNull(); // there's still an open item
});

test("shows the all-clear affordance when nothing is open", () => {
  renderWith([todo({ id: "a", title: "done", completed: true })]);
  expect(screen.getByText("all clear")).toBeTruthy();
});

test("surfaces sync state: a spinner while pending, an amber dot on error", () => {
  renderWith([
    todo({ id: "a", title: "syncing", pending: true }),
    todo({ id: "b", title: "failed", pending: true, error: true, createdAt: 1 }),
  ]);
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
