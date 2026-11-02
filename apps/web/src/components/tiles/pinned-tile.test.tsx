import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import type { ShortcutsResponse } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { setAiAvailableOverride } from "@web/lib/use-ai-available";
import { PinnedTile } from "@web/components/tiles/pinned-tile";

afterEach(() => {
  setAiAvailableOverride(null);
  cleanup();
});

function renderWith(
  shortcuts: ShortcutsResponse["shortcuts"],
  searchHistory = true,
  extraSettings: Record<string, unknown> = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData<ShortcutsResponse>(["shortcuts"], { shortcuts });
  queryClient.setQueryData(["config"], { settings: { searchHistory, ...extraSettings } });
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
  expect(screen.getByText(/Pin to Quick Launch/)).toBeTruthy();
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
    pinned: true,
    name: "GitHub",
  },
  { id: "a1", kind: "app", target: "Slack", category: "Work", pinned: true, name: "Slack" },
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

test("launch buttons take their Tab slot from settings.tabPriority, or 0 when not listed", () => {
  const pinned: ShortcutsResponse["shortcuts"] = [
    { id: "a", kind: "url", target: "https://github.com", category: "Dev", pinned: true, name: "GitHub" },
  ];
  renderWith(pinned, true, { tabPriority: ["shortcuts", "quick-launch"] });
  expect(screen.getByLabelText("Launch GitHub").tabIndex).toBe(2);
  cleanup();
  renderWith(pinned, true, { tabPriority: ["search"] });
  expect(screen.getByLabelText("Launch GitHub").tabIndex).toBe(0);
});

test("pinned tool shortcuts are hidden without AI and shown with AI", () => {
  const tool: ShortcutsResponse["shortcuts"] = [
    { id: "t1", kind: "utility", target: "assistant", category: "Tools", pinned: true, name: "AI Assistant" },
  ];
  setAiAvailableOverride(false);
  renderWith(tool);
  expect(screen.queryByLabelText("Launch AI Assistant")).toBeNull();
  cleanup();
  setAiAvailableOverride(true);
  renderWith(tool);
  expect(screen.getByLabelText("Launch AI Assistant")).toBeTruthy();
});

test("a pinned url shortcut with a non-http target is not rendered as a link", () => {
  renderWith([
    { id: "j", kind: "url", target: "javascript:alert(1)", category: "Dev", pinned: true, name: "Evil" },
  ]);
  expect(screen.getByLabelText("Launch Evil").tagName).toBe("BUTTON");
});

test("a pinned Lucide icon renders as a daemon-served mask", () => {
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL("http://localhost/");
  renderWith([
    { id: "p", kind: "app", target: "Slack", category: "Work", pinned: true, name: "Slack", icon: "lucide:Pin" },
  ]);
  expect(
    screen.getByLabelText("Launch Slack").querySelector("[data-icon-mask]")?.getAttribute("data-icon-mask"),
  ).toBe("/api/icons/v/l1.66.0-s16.24.1/lucide/Pin.svg");
});

test("each pinned tile shows its name on hover and on keyboard focus", () => {
  renderWith([
    { id: "a", kind: "app", target: "Slack", category: "Work", pinned: true, name: "Slack" },
  ]);
  const tile = screen.getByLabelText("Launch Slack");
  expect(screen.queryByText("Slack")).toBeNull();
  fireEvent.focus(tile);
  expect(screen.getByText("Slack")).toBeTruthy();
  fireEvent.blur(tile);
  expect(screen.queryByText("Slack")).toBeNull();
  fireEvent.mouseEnter(tile.parentElement as HTMLElement);
  expect(screen.getByText("Slack")).toBeTruthy();
  fireEvent.mouseLeave(tile.parentElement as HTMLElement);
  expect(screen.queryByText("Slack")).toBeNull();
});

test("a pinned url shortcut with a non-http target records nothing", async () => {
  const origFetch = globalThis.fetch;
  const posts: string[] = [];
  globalThis.fetch = mock((url: string, init?: RequestInit) => {
    if (init?.method === "POST") posts.push(String(url));
    return Promise.resolve(new Response(null, { status: 204 }));
  }) as unknown as typeof fetch;
  try {
    renderWith([
      { id: "x", kind: "url", target: "javascript:alert(1)", category: "X", pinned: true, name: "Bad" },
    ]);
    fireEvent.click(screen.getByLabelText("Launch Bad"));
    await Promise.resolve();
    expect(posts).toEqual([]);
  } finally {
    globalThis.fetch = origFetch;
  }
});
