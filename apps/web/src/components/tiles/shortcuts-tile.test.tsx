import { afterEach, expect, test } from "bun:test";
import type { ShortcutsResponse } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ShortcutsTile } from "@web/components/tiles/shortcuts-tile";

// RTL's auto-cleanup doesn't fire under bun:test (see services-tile.test.tsx).
afterEach(cleanup);

function renderWith(shortcuts: ShortcutsResponse["shortcuts"]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData<ShortcutsResponse>(["shortcuts"], { shortcuts });
  render(
    <QueryClientProvider client={queryClient}>
      <ShortcutsTile />
    </QueryClientProvider>,
  );
}

test("renders shortcuts grouped by category, each launchable", () => {
  renderWith([
    {
      id: "a",
      kind: "url",
      target: "https://github.com",
      category: "Development",
      pinned: false,
      name: "GitHub",
    },
    { id: "b", kind: "app", target: "Slack", category: "Work", pinned: true, name: "Slack" },
  ]);

  // Category labels (small-caps, but text content is the raw label).
  expect(screen.getByText("Development")).toBeTruthy();
  expect(screen.getByText("Work")).toBeTruthy();

  // Each tile launches on click (not in edit mode).
  expect(screen.getByLabelText("Launch GitHub")).toBeTruthy();
  expect(screen.getByLabelText("Launch Slack")).toBeTruthy();
});

test("shows the empty state when there are no shortcuts", () => {
  renderWith([]);
  expect(screen.getByText(/No shortcuts yet/)).toBeTruthy();
});

test("Edit toggle reveals add + per-tile remove and switches tiles to edit", () => {
  renderWith([
    {
      id: "a",
      kind: "url",
      target: "https://github.com",
      category: "Development",
      pinned: false,
      name: "GitHub",
    },
  ]);

  // Not editing: no add button, tiles launch.
  expect(screen.queryByLabelText("Add a shortcut")).toBeNull();

  fireEvent.click(screen.getByText("Edit"));

  // Editing: add appears, the tile now edits + offers remove.
  expect(screen.getByLabelText("Add a shortcut")).toBeTruthy();
  expect(screen.getByLabelText("Edit GitHub")).toBeTruthy();
  expect(screen.getByLabelText("Remove GitHub")).toBeTruthy();
});

test("the add form exposes kind toggle and target field", () => {
  renderWith([]);
  fireEvent.click(screen.getByText("Edit"));
  fireEvent.click(screen.getByLabelText("Add a shortcut"));

  expect(screen.getByLabelText("Target")).toBeTruthy();
  expect(screen.getByText("URL")).toBeTruthy();
  expect(screen.getByText("App")).toBeTruthy();
  // The pin toggle makes a shortcut reachable from the quick-launch row.
  expect(screen.getByText("Pin to quick launch")).toBeTruthy();
});
