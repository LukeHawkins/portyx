import { afterAll, afterEach, beforeAll, beforeEach, expect, mock, spyOn, test } from "bun:test";
import type { HistoryEntry, ServiceStatus, ShortcutView } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setAiAvailableOverride } from "@web/lib/use-ai-available";
import { SearchBar } from "@web/components/search-bar";

afterEach(() => {
  setAiAvailableOverride(null);
  cleanup();
});

const NOW = Date.now();
const shortcuts: ShortcutView[] = [
  {
    id: "gh",
    kind: "url",
    target: "https://github.com",
    category: "Dev",
    pinned: false,
    name: "GitHub",
  },
  {
    id: "fg",
    kind: "app",
    target: "Figma",
    category: "Design",
    pinned: false,
    name: "Figma",
  },
];
let entries: HistoryEntry[] = [];
let services: ServiceStatus[] = [];
let posts: unknown[] = [];
let launches: string[] = [];
let historyFetches = 0;

const origFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = mock((url: string, init?: RequestInit) => {
    const json = (body: unknown) =>
      Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    if (init?.method === "POST") {
      if (String(url).endsWith("/api/history")) posts.push(JSON.parse(String(init.body)));
      else launches.push(String(url));
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (String(url).endsWith("/api/history")) {
      historyFetches++;
      return json({ entries });
    }
    if (String(url).endsWith("/api/shortcuts")) return json({ shortcuts });
    if (String(url).endsWith("/api/services")) return json({ services });
    return json({});
  }) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = origFetch;
});

let assign: ReturnType<typeof spyOn>;
beforeEach(() => {
  entries = [];
  services = [];
  posts = [];
  launches = [];
  historyFetches = 0;
  assign = spyOn(window.location, "assign").mockImplementation(() => {});
});
afterEach(() => assign.mockRestore());

function search(
  text: string,
  searchHistory = true,
  cached?: HistoryEntry[],
  extraSettings: Record<string, unknown> = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(["config"], { settings: { searchHistory, ...extraSettings } });
  if (cached) queryClient.setQueryData(["history"], { entries: cached });
  render(
    <QueryClientProvider client={queryClient}>
      <SearchBar />
    </QueryClientProvider>,
  );
  const input = screen.getByLabelText<HTMLInputElement>(/Search Google/);
  return {
    input,
    type: async () => {
      await waitFor(() => expect(queryClient.getQueryData(["shortcuts"])).toBeTruthy());
      fireEvent.focus(input);
      if (searchHistory) {
        await waitFor(() => expect(queryClient.getQueryData(["history"])).toBeTruthy());
      }
      fireEvent.change(input, { target: { value: text } });
      return input;
    },
  };
}

function enter(input: HTMLElement) {
  fireEvent.submit(input.closest("form") as HTMLFormElement);
}

test("a lone shortcut match still opens on Enter when history rows are also listed", async () => {
  entries = [{ kind: "search", value: "figma tips", visits: [NOW], count: 1 }];
  const { type } = search("figma");
  const input = await type();
  await waitFor(() => expect(screen.getByText("figma tips")).toBeTruthy());
  enter(input);
  expect(posts).toContainEqual({ kind: "shortcut", value: "fg" });
  expect(assign).not.toHaveBeenCalled();
  expect(launches).toEqual(["/api/shortcuts/fg/launch"]);
});

test("Enter on a history URL with a non-http protocol never navigates to it", async () => {
  entries = [{ kind: "url", value: "javascript:alert(1)//zzz", visits: [NOW], count: 1 }];
  const { type } = search("zzz");
  const input = await type();
  fireEvent.keyDown(input, { key: "ArrowDown" });
  enter(input);
  for (const call of assign.mock.calls) expect(String(call[0])).not.toStartWith("javascript:");
});

test("-x does not open an unrelated lone shortcut", async () => {
  const { type } = search("-x");
  const input = await type();
  enter(input);
  expect(posts).not.toContainEqual({ kind: "shortcut", value: "gh" });
  expect(posts).toContainEqual({ kind: "search", value: "-x" });
  expect(String(assign.mock.calls[0][0])).toContain("google.com/search?q=-x");
});

test("a lone fuzzy match whose name does not contain the query is searched, not launched", async () => {
  const { type } = search("gthub");
  const input = await type();
  await waitFor(() => expect(screen.getByText("GitHub")).toBeTruthy());
  enter(input);
  expect(posts).toEqual([{ kind: "search", value: "gthub" }]);
  expect(String(assign.mock.calls[0][0])).toContain("google.com/search?q=gthub");
});

test("with search history off: no history fetch, no record, shortcuts only", async () => {
  entries = [{ kind: "search", value: "github actions", visits: [NOW], count: 1 }];
  // A stale cache from before the setting was switched off must not show either.
  const { type } = search("github", false, entries);
  const input = await type();
  await waitFor(() => expect(screen.getByText("GitHub")).toBeTruthy());
  expect(screen.queryByText("github actions")).toBeNull();
  expect(historyFetches).toBe(0);
  // The lone shortcut still launches by Enter, but nothing is recorded.
  enter(input);
  await Promise.resolve();
  expect(posts).toEqual([]);
});

test("with search history off, a typed web search is not recorded", async () => {
  const { type } = search("zzz query", false);
  const input = await type();
  enter(input);
  expect(posts).toEqual([]);
  expect(String(assign.mock.calls[0][0])).toContain("google.com/search?q=zzz%20query");
});

test("with search history on, the history rows show and are fetched", async () => {
  entries = [{ kind: "search", value: "github actions", visits: [NOW], count: 1 }];
  const { type } = search("github");
  await type();
  await waitFor(() => expect(screen.getByText("github actions")).toBeTruthy());
  expect(historyFetches).toBe(1);
});

test("the search input takes its Tab slot from settings.tabPriority", () => {
  const { input } = search("", true, undefined, { tabPriority: ["shortcuts", "search"] });
  expect(input.tabIndex).toBe(2);
  cleanup();
  const listed = search("", true, undefined, { tabPriority: ["search"] });
  expect(listed.input.tabIndex).toBe(1);
  cleanup();
  const unlisted = search("", true, undefined, { tabPriority: [] });
  expect(unlisted.input.tabIndex).toBe(0);
});

test("Cmd+K and tab visibility do not pull focus out of an open dialog", () => {
  const { input } = search("");
  const focus = spyOn(input, "focus");
  const dialog = document.createElement("dialog");
  dialog.setAttribute("open", "");
  document.body.appendChild(dialog);
  try {
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(focus).not.toHaveBeenCalled();
  } finally {
    dialog.remove();
  }
  fireEvent.keyDown(window, { key: "k", metaKey: true });
  expect(focus).toHaveBeenCalledTimes(1);
  document.dispatchEvent(new Event("visibilitychange"));
  expect(focus).toHaveBeenCalledTimes(2);
});

test("tool shortcuts are not searchable without AI, and are with AI", async () => {
  shortcuts.push({
    id: "ai",
    kind: "utility",
    target: "assistant",
    category: "Tools",
    pinned: false,
    name: "AI Assistant",
  });
  try {
    setAiAvailableOverride(false);
    const off = search("assistant");
    await off.type();
    expect(screen.queryByText("AI Assistant")).toBeNull();
    cleanup();
    setAiAvailableOverride(true);
    const on = search("assistant");
    await on.type();
    await waitFor(() => expect(screen.getByText("AI Assistant")).toBeTruthy());
  } finally {
    shortcuts.pop();
  }
});

test("typing a javascript:// URL searches the web instead of navigating to it", async () => {
  const { type } = search("zzz");
  const input = await type();
  fireEvent.change(input, { target: { value: "javascript://%0aalert(1)" } });
  enter(input);
  expect(assign).toHaveBeenCalledTimes(1);
  expect(String(assign.mock.calls[0][0])).toStartWith("https://www.google.com/search?q=");
});

test("a url shortcut with a non-http target is never navigated to", async () => {
  const bad: ShortcutView = {
    id: "bad",
    kind: "url",
    target: "ftp://evil.test/",
    category: "X",
    pinned: false,
    name: "Badlink",
  };
  shortcuts.push(bad);
  try {
    const { type } = search("badlink");
    const input = await type();
    await waitFor(() => expect(screen.getByText("Badlink")).toBeTruthy());
    const before = window.location.href;
    enter(input);
    expect(window.location.href).toBe(before);
    expect(window.location.href).not.toStartWith("ftp:");
  } finally {
    shortcuts.pop();
  }
});

test("a running web service matches by name and Enter on its row opens its http URL", async () => {
  services = [
    { port: 3000, name: "Vite dev", online: true, pinned: false, autoDiscovered: true, http: true },
  ];
  const { type } = search("vite");
  const input = await type();
  await waitFor(() => expect(screen.getByText("Vite dev")).toBeTruthy());
  fireEvent.keyDown(input, { key: "ArrowDown" });
  enter(input);
  expect(assign).toHaveBeenCalledWith("http://localhost:3000");
});

test("shows a quiet hint when nothing matches", async () => {
  const { type } = search("qqzzxx");
  await type();
  await waitFor(() => expect(screen.getByText(/No matches: Enter searches the web/)).toBeTruthy());
});

test("an initials query finds a multi-word shortcut", async () => {
  shortcuts.push({
    id: "hn",
    kind: "url",
    target: "https://news.ycombinator.com",
    category: "Reading",
    pinned: false,
    name: "Hacker News",
  });
  try {
    const { type } = search("hn");
    await type();
    await waitFor(() => expect(screen.getByText("Hacker News")).toBeTruthy());
  } finally {
    shortcuts.pop();
  }
});

test("an initials match is a lone match: Enter launches it, not a web search", async () => {
  shortcuts.push({
    id: "hn",
    kind: "url",
    target: "https://news.ycombinator.com",
    category: "Reading",
    pinned: false,
    name: "Hacker News",
  });
  try {
    const { type } = search("hn");
    const input = await type();
    await waitFor(() => expect(screen.getByText("Hacker News")).toBeTruthy());
    enter(input);
    expect(launches.length + posts.length).toBeGreaterThan(0);
    for (const call of assign.mock.calls) expect(String(call[0])).not.toContain("google.com");
  } finally {
    shortcuts.pop();
  }
});

test("a single service match launches on Enter", async () => {
  services = [
    { port: 3000, name: "Vite dev", online: true, pinned: false, autoDiscovered: true, http: true },
  ];
  const { type } = search("vite");
  const input = await type();
  await waitFor(() => expect(screen.getByText("Vite dev")).toBeTruthy());
  enter(input);
  expect(assign).toHaveBeenCalledWith("http://localhost:3000");
});
