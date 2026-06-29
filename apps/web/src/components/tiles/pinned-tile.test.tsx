import { afterEach, expect, test } from "bun:test";
import type { ShortcutsResponse } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { PinnedTile } from "@web/components/tiles/pinned-tile";

afterEach(cleanup);

function renderWith(shortcuts: ShortcutsResponse["shortcuts"]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData<ShortcutsResponse>(["shortcuts"], { shortcuts });
  render(
    <QueryClientProvider client={queryClient}>
      <PinnedTile />
    </QueryClientProvider>,
  );
}

test("shows only the pinned shortcuts as launch buttons", () => {
  renderWith([
    {
      id: "a",
      kind: "url",
      target: "https://github.com",
      category: "Dev",
      pinned: true,
      name: "GitHub",
    },
    { id: "b", kind: "app", target: "Slack", category: "Work", pinned: false, name: "Slack" },
  ]);

  expect(screen.getByLabelText("Launch GitHub")).toBeTruthy();
  expect(screen.queryByLabelText("Launch Slack")).toBeNull();
});

test("invites pinning when nothing is pinned", () => {
  renderWith([
    { id: "b", kind: "app", target: "Slack", category: "Work", pinned: false, name: "Slack" },
  ]);
  expect(screen.getByText(/Pin a shortcut/)).toBeTruthy();
});
