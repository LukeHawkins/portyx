import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import type { ShortcutsResponse, ShortcutView } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ShortcutIcon, ShortcutsTile } from "@web/components/tiles/shortcuts-tile";
import { useUiStore } from "@web/store/ui";

// RTL's auto-cleanup doesn't fire under bun:test (see services-tile.test.tsx).
// Also reset shared Zustand UI state so tests don't bleed into each other.
afterEach(() => {
  useUiStore.setState({ shortcutsEditing: false });
  cleanup();
});

function renderWith(shortcuts: ShortcutsResponse["shortcuts"], searchHistory = true) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData<ShortcutsResponse>(["shortcuts"], { shortcuts });
  queryClient.setQueryData(["config"], { settings: { searchHistory } });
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

  // Unpinned shortcut appears in the rail with its category label.
  expect(screen.getByText("Development")).toBeTruthy();
  expect(screen.getByLabelText("Launch GitHub")).toBeTruthy();

  // Pinned shortcut is hidden from the rail (it lives in the Pinned tile instead).
  expect(screen.queryByText("Work")).toBeNull();
  expect(screen.queryByLabelText("Launch Slack")).toBeNull();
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

  fireEvent.click(screen.getByLabelText("Edit shortcuts"));

  // Editing: add appears, the tile now edits + offers remove.
  expect(screen.getByLabelText("Add a shortcut")).toBeTruthy();
  expect(screen.getByLabelText("Edit GitHub")).toBeTruthy();
  expect(screen.getByLabelText("Remove GitHub")).toBeTruthy();
});

test("the add form exposes kind toggle and target field", () => {
  renderWith([]);
  fireEvent.click(screen.getByLabelText("Edit shortcuts"));
  fireEvent.click(screen.getByLabelText("Add a shortcut"));

  expect(screen.getByLabelText("URL")).toBeTruthy();
  expect(screen.getByRole("button", { name: "URL" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "App" })).toBeTruthy();
  // The pin toggle makes a shortcut reachable from the quick-launch row.
  expect(screen.getByText("Pin to quick launch")).toBeTruthy();
});

test("ShortcutIcon recovers from a load failure when the icon URL changes", () => {
  const base: ShortcutView = {
    id: "1",
    kind: "url",
    target: "https://a.test",
    category: "Dev",
    pinned: false,
    name: "Acme",
  };
  // Absolute URLs: happy-dom resolves an <img src> against `about:blank` and a
  // *relative* URL throws there, which would dispatch a synchronous `error` and
  // pre-empt the case under test (image file-loading is off, so no real fetch).
  const { container, rerender } = render(
    <ShortcutIcon shortcut={{ ...base, iconUrl: "http://host/old.png" }} />,
  );
  const img = container.querySelector("img");
  if (!img) throw new Error("expected an img");
  expect(img.getAttribute("src")).toBe("http://host/old.png");

  // Simulate the favicon failing to load → falls back to the letter glyph.
  fireEvent.error(img);
  expect(container.querySelector("img")).toBeNull();

  // Editing the icon URL must clear the stuck failure and try the new source.
  rerender(<ShortcutIcon shortcut={{ ...base, iconUrl: "http://host/new.png" }} />);
  expect(container.querySelector("img")?.getAttribute("src")).toBe("http://host/new.png");
});

// --- history recording ---

const origFetch = globalThis.fetch;
let recorded: { kind: string; value: string; keepalive?: boolean }[] = [];
let stopNav: (e: Event) => void;
beforeEach(() => {
  recorded = [];
  globalThis.fetch = mock((url: string, init?: RequestInit) => {
    if (String(url).endsWith("/api/history") && init?.method === "POST") {
      recorded.push({ ...JSON.parse(String(init.body)), keepalive: init.keepalive });
    }
    return Promise.resolve(new Response(null, { status: 204 }));
  }) as unknown as typeof fetch;
  // Stop happy-dom from really navigating on anchor clicks.
  stopNav = (e) => e.preventDefault();
  document.addEventListener("click", stopNav);
});
afterEach(() => {
  globalThis.fetch = origFetch;
  document.removeEventListener("click", stopNav);
});

const recordable: ShortcutsResponse["shortcuts"] = [
  {
    id: "u1",
    kind: "url",
    target: "https://github.com",
    category: "Dev",
    pinned: false,
    name: "GitHub",
  },
  { id: "a1", kind: "app", target: "Slack", category: "Work", pinned: false, name: "Slack" },
];

test("records a use on anchor click and on middle-click, without blocking the link", async () => {
  renderWith(recordable);
  const link = screen.getByLabelText("Launch GitHub");
  const click = fireEvent.click(link);
  // fireEvent returns false when preventDefault ran: only our test listener may do that.
  expect(click).toBe(false);
  fireEvent(link, new MouseEvent("auxclick", { button: 1, bubbles: true }));
  fireEvent(link, new MouseEvent("auxclick", { button: 2, bubbles: true }));
  await Promise.resolve();
  expect(recorded).toEqual([
    { kind: "shortcut", value: "u1", keepalive: true },
    { kind: "shortcut", value: "u1", keepalive: true },
  ]);
});

test("records a use when an app shortcut launches", async () => {
  renderWith(recordable);
  fireEvent.click(screen.getByLabelText("Launch Slack"));
  await Promise.resolve();
  expect(recorded).toEqual([{ kind: "shortcut", value: "a1", keepalive: true }]);
});

test("records nothing while search history is off", async () => {
  renderWith(recordable, false);
  fireEvent.click(screen.getByLabelText("Launch GitHub"));
  fireEvent(
    screen.getByLabelText("Launch GitHub"),
    new MouseEvent("auxclick", { button: 1, bubbles: true }),
  );
  fireEvent.click(screen.getByLabelText("Launch Slack"));
  await Promise.resolve();
  expect(recorded).toEqual([]);
});
