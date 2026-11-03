import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import type { ShortcutsResponse, ShortcutView } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  firstGrapheme,
  ShortcutForm,
  ShortcutIcon,
  ShortcutsTile,
} from "@web/components/tiles/shortcuts-tile";
import { setAiAvailableOverride } from "@web/lib/use-ai-available";
import { useUiStore } from "@web/store/ui";

// RTL's auto-cleanup doesn't fire under bun:test (see services-tile.test.tsx).
// Also reset shared Zustand UI state so tests don't bleed into each other.
// The Tool kind needs an AI backend: these tests assume one unless a test turns it off.
beforeEach(() => setAiAvailableOverride(true));
afterEach(() => {
  setAiAvailableOverride(null);
  useUiStore.setState({ shortcutsEditing: false });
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

  // Not editing: the add button is already reachable, tiles launch.
  expect(screen.getByLabelText("Add a shortcut")).toBeTruthy();
  expect(screen.queryByLabelText("Remove GitHub")).toBeNull();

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
  expect(screen.getByText("Pin to Quick Launch")).toBeTruthy();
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

// --- keyboard access ---

const oneUrl: ShortcutsResponse["shortcuts"] = [
  { id: "u1", kind: "url", target: "https://github.com", category: "Dev", pinned: false, name: "GitHub" },
];

test("shortcut controls take their Tab slot from settings.tabPriority", () => {
  renderWith(oneUrl, true, { tabPriority: ["shortcuts", "search"] });
  expect(screen.getByLabelText("Launch GitHub").tabIndex).toBe(1);
  expect(screen.getByLabelText("Edit shortcuts").tabIndex).toBe(1);
  cleanup();
  renderWith(oneUrl, true, { tabPriority: ["search", "quick-launch", "shortcuts"] });
  expect(screen.getByLabelText("Launch GitHub").tabIndex).toBe(3);
});

test("with the tile not listed, every control is reachable in page order (0, not -1)", () => {
  renderWith(oneUrl, true, { tabPriority: ["search"] });
  expect(screen.getByLabelText("Edit shortcuts").tabIndex).toBe(0);
  fireEvent.click(screen.getByLabelText("Edit shortcuts"));
  for (const label of ["Add a shortcut", "Remove GitHub", "Edit GitHub"]) {
    expect(screen.getByLabelText(label).tabIndex).toBe(0);
  }
  expect(screen.getByLabelText("Done editing").tabIndex).toBe(0);
});

function renderForm(
  onEscape: () => void,
  opts: { categories?: string[]; shortcut?: ShortcutView; apps?: { name: string; path: string }[] } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(["config"], { settings: {} });
  queryClient.setQueryData(["apps"], { apps: opts.apps ?? [] });
  render(
    <QueryClientProvider client={queryClient}>
      {/* Stands in for the form dialog: any Escape reaching it would close the form. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: stands in for the form dialog */}
      <div
        onKeyDown={(e) => {
          if (e.key === "Escape") onEscape();
        }}
      >
        <ShortcutForm
          busy={false}
          shortcut={opts.shortcut}
          existingCategories={opts.categories ?? ["Dev", "Work"]}
          onSubmit={() => {}}
        />
      </div>
    </QueryClientProvider>,
  );
}

test("a category option applies on click alone (what Enter sends), not only pointerdown", () => {
  renderForm(() => {});
  const input = screen.getByLabelText<HTMLInputElement>("Category");
  fireEvent.focus(input);
  fireEvent.click(screen.getByRole("button", { name: "Work" }));
  expect(input.value).toBe("Work");
  expect(screen.queryByRole("button", { name: "Dev" })).toBeNull();
});

test("a select option applies on click alone; Escape closes only the select", () => {
  let escapes = 0;
  renderForm(() => escapes++);
  fireEvent.click(screen.getByRole("button", { name: "Tool" }));
  const trigger = screen.getByLabelText("Built-in tool");
  fireEvent.click(trigger);
  const options = screen.getAllByRole("option");
  expect(options.length).toBeGreaterThan(0);
  fireEvent.click(options[0].querySelector("button") as HTMLButtonElement);
  expect(screen.queryByRole("listbox")).toBeNull();
  fireEvent.click(trigger);
  expect(screen.queryByRole("listbox")).toBeTruthy();
  fireEvent.keyDown(trigger, { key: "Escape" });
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(escapes).toBe(0);
});

test("Escape in the category combobox closes only the list, then a second Escape reaches the form", () => {
  let escapes = 0;
  renderForm(() => escapes++);
  const input = screen.getByLabelText("Category");
  fireEvent.focus(input);
  expect(screen.queryByRole("button", { name: "Work" })).toBeTruthy();
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.queryByRole("button", { name: "Work" })).toBeNull();
  expect(escapes).toBe(0);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(escapes).toBe(1);
});

test("Escape outside the category combobox closes only the list and refocuses the input", () => {
  let escapes = 0;
  renderForm(() => escapes++);
  const input = screen.getByLabelText("Category");
  fireEvent.focus(input);
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.queryByRole("button", { name: "Work" })).toBeNull();
  expect(escapes).toBe(0);
  expect(document.activeElement).toBe(input);
});

test("the first field of the add form is marked data-autofocus", () => {
  renderForm(() => {});
  expect(screen.getByLabelText("URL").hasAttribute("data-autofocus")).toBe(true);
});

test("a busy launch tile keeps focus: aria-disabled, not disabled", async () => {
  // The launch request never settles, so the tile stays busy.
  globalThis.fetch = mock(() => new Promise(() => {})) as unknown as typeof fetch;
  renderWith(recordable);
  const slack = screen.getByLabelText("Launch Slack");
  slack.focus();
  fireEvent.click(slack);
  await waitFor(() => expect(slack.getAttribute("aria-disabled")).toBe("true"));
  expect(slack.hasAttribute("disabled")).toBe(false);
  expect(document.activeElement).toBe(slack);
});

test("Escape is not swallowed while a combobox has no list to close", () => {
  let escapes = 0;
  renderForm(() => escapes++, { categories: [] });
  const input = screen.getByLabelText("Category");
  fireEvent.focus(input);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(escapes).toBe(1);
});

test("a picker closes when focus leaves it, so a later Escape reaches the form", () => {
  let escapes = 0;
  renderForm(() => escapes++);
  const input = screen.getByLabelText("Category");
  fireEvent.focus(input);
  expect(screen.queryByRole("button", { name: "Work" })).toBeTruthy();
  fireEvent.focusOut(input, { relatedTarget: screen.getByRole("button", { name: "App" }) });
  expect(screen.queryByRole("button", { name: "Work" })).toBeNull();
  fireEvent.keyDown(screen.getByRole("button", { name: "App" }), { key: "Escape" });
  expect(escapes).toBe(1);
});

test("Escape during IME composition is ignored by an open picker", () => {
  let escapes = 0;
  renderForm(() => escapes++);
  fireEvent.focus(screen.getByLabelText("Category"));
  fireEvent.keyDown(document.body, { key: "Escape", isComposing: true });
  expect(screen.queryByRole("button", { name: "Work" })).toBeTruthy();
  expect(escapes).toBe(0);
});

test("one Escape closes only one of two open pickers", () => {
  let escapes = 0;
  renderForm(() => escapes++);
  fireEvent.focus(screen.getByLabelText("Category"));
  fireEvent.click(screen.getByRole("button", { name: /Choose icon/ }));
  const open = () =>
    Number(screen.queryByRole("button", { name: "Work" }) !== null) +
    Number(screen.queryByLabelText("Search brands") !== null);
  expect(open()).toBe(2);
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(open()).toBe(1);
  expect(escapes).toBe(0);
});

test("the app picker does not open its list on the initial focus, only on input or a click", () => {
  const app: ShortcutView = { id: "a1", kind: "app", target: "Slack", category: "Work", pinned: false, name: "Slack" };
  renderForm(() => {}, { shortcut: app, apps: [{ name: "Slack", path: "/Applications/Slack.app" }] });
  const input = screen.getByLabelText<HTMLInputElement>("Target app");
  expect(input.hasAttribute("data-autofocus")).toBe(true);
  input.focus();
  fireEvent.focus(input);
  expect(screen.queryByRole("button", { name: "Slack" })).toBeNull();
  fireEvent.click(input);
  expect(screen.queryByRole("button", { name: "Slack" })).toBeTruthy();
});

test("the tool (select) form marks its first field for initial focus", () => {
  renderForm(() => {});
  fireEvent.click(screen.getByRole("button", { name: "Tool" }));
  expect(screen.getByLabelText("Built-in tool").hasAttribute("data-autofocus")).toBe(true);
});

test("two fast clicks on Remove send one delete", async () => {
  const deletes: string[] = [];
  // The delete never settles, so the second click lands while the first is in flight.
  globalThis.fetch = mock((url: string, init?: RequestInit) => {
    if (init?.method === "DELETE") deletes.push(String(url));
    return new Promise(() => {});
  }) as unknown as typeof fetch;
  renderWith(oneUrl);
  fireEvent.click(screen.getByLabelText("Edit shortcuts"));
  const remove = screen.getByLabelText("Remove GitHub");
  fireEvent.click(remove);
  await waitFor(() => expect(remove.getAttribute("aria-disabled")).toBe("true"));
  fireEvent.click(remove);
  expect(deletes).toEqual(["/api/shortcuts/u1"]);
});

// --- AI-dependent tools ---

const toolShortcut: ShortcutView = {
  id: "t1",
  kind: "utility",
  target: "assistant",
  category: "Tools",
  pinned: false,
  name: "AI Assistant",
};

test("the add form offers URL, App and Tool with AI", () => {
  renderForm(() => {});
  for (const name of ["URL", "App", "Tool"]) {
    expect(screen.getByRole("button", { name })).toBeTruthy();
  }
});

test("the add form offers only URL and App without AI", () => {
  setAiAvailableOverride(false);
  renderForm(() => {});
  expect(screen.getByRole("button", { name: "URL" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "App" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Tool" })).toBeNull();
});

test("the tool select lists every tool with AI", () => {
  renderForm(() => {});
  fireEvent.click(screen.getByRole("button", { name: "Tool" }));
  fireEvent.click(screen.getByLabelText("Built-in tool"));
  expect(screen.getAllByRole("option").length).toBe(2);
});

test("tool shortcuts are hidden from the grid without AI and stay in the config", () => {
  setAiAvailableOverride(false);
  renderWith([toolShortcut, ...oneUrl]);
  expect(screen.queryByLabelText("Launch AI Assistant")).toBeNull();
  expect(screen.getByLabelText("Launch GitHub")).toBeTruthy();
  // Not deleted: they come back when AI is available.
  cleanup();
  setAiAvailableOverride(true);
  renderWith([toolShortcut, ...oneUrl]);
  expect(screen.getByLabelText("Launch AI Assistant")).toBeTruthy();
});

// happy-dom resolves a relative <img src> against about:blank and fires a synchronous
// `error`. Give the window a real origin so the daemon-relative icon URLs load quietly.
function useLocalOrigin() {
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(
    "http://localhost/",
  );
}

test("ShortcutIcon renders a brand icon as an img of the daemon SVG URL", () => {
  useLocalOrigin();
  const { container } = render(
    <ShortcutIcon
      shortcut={{ id: "1", kind: "url", target: "https://a.test", category: "Dev", pinned: false, name: "GH", icon: "si:github" }}
    />,
  );
  expect(container.querySelector("img")?.getAttribute("src")).toBe("/api/icons/v/l1.66.0-s16.24.1/si/github.svg");
});

test("ShortcutIcon renders a Lucide icon as a currentColor mask of the daemon SVG URL", () => {
  useLocalOrigin();
  const { container } = render(
    <ShortcutIcon
      shortcut={{ id: "1", kind: "url", target: "https://a.test", category: "Dev", pinned: false, name: "P", icon: "lucide:Pin" }}
    />,
  );
  const mask = container.querySelector("[data-icon-mask]") as HTMLElement | null;
  expect(mask?.getAttribute("data-icon-mask")).toBe("/api/icons/v/l1.66.0-s16.24.1/lucide/Pin.svg");
  expect(mask?.className).toContain("bg-current");
  expect(container.querySelector(":scope > img")).toBeNull();
});

test("ShortcutIcon falls back to the favicon when the brand icon fails to load", () => {
  useLocalOrigin();
  const { container } = render(
    <ShortcutIcon
      shortcut={{ id: "1", kind: "url", target: "https://a.test", category: "Dev", pinned: false, name: "X", icon: "si:nope", iconUrl: "http://host/f.png" }}
    />,
  );
  fireEvent.error(container.querySelector("img") as HTMLImageElement);
  expect(container.querySelector("img")?.getAttribute("src")).toBe("http://host/f.png");
});

test("a url shortcut with a non-http target is not a link and never navigates", () => {
  renderWith([
    { id: "j", kind: "url", target: "javascript:alert(1)", category: "Dev", pinned: false, name: "Evil" },
  ]);
  const tile = screen.getByLabelText("Launch Evil");
  expect(tile.tagName).toBe("BUTTON");
  const before = window.location.href;
  fireEvent.click(tile);
  expect(window.location.href).toBe(before);
});

test("ShortcutIcon falls back to the letter glyph when the Lucide icon is unknown to the daemon", () => {
  useLocalOrigin();
  const { container } = render(
    <ShortcutIcon
      shortcut={{ id: "1", kind: "app", target: "Slack", category: "Dev", pinned: false, name: "Slack", icon: "lucide:Gone" }}
    />,
  );
  expect(container.querySelector("[data-icon-mask]")).toBeTruthy();
  fireEvent.error(container.querySelector("[data-icon-mask] img") as HTMLImageElement);
  expect(container.querySelector("[data-icon-mask]")).toBeNull();
  expect(container.textContent).toBe("S");
});

// --- empty states, form errors, keyboard flow ---

test("the empty state has an Add your first shortcut button that works outside edit mode", () => {
  renderWith([]);
  expect(screen.queryByLabelText("URL")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Add your first shortcut" }));
  expect(screen.getByLabelText("URL")).toBeTruthy();
});

test("the + button opens the add form without entering edit mode", () => {
  renderWith(oneUrl);
  fireEvent.click(screen.getByLabelText("Add a shortcut"));
  expect(screen.getByLabelText("URL")).toBeTruthy();
});

test("the portyx:add-shortcut window event opens the add form", () => {
  renderWith(oneUrl);
  expect(screen.queryByLabelText("URL")).toBeNull();
  act(() => {
    window.dispatchEvent(new Event("portyx:add-shortcut"));
  });
  expect(screen.getByLabelText("URL")).toBeTruthy();
});

test("when every shortcut is pinned the tile says so", () => {
  renderWith([{ ...oneUrl[0], pinned: true }]);
  expect(screen.getByText("All your shortcuts are pinned to Quick Launch")).toBeTruthy();
});

test("the add form explains Pin to Quick Launch", () => {
  renderWith([]);
  fireEvent.click(screen.getByLabelText("Add a shortcut"));
  expect(screen.getByText("Pin to Quick Launch")).toBeTruthy();
  expect(screen.getByText(/show in the Quick Launch tile/)).toBeTruthy();
});

test("a rejected add keeps the dialog open and shows the daemon's message inline", async () => {
  globalThis.fetch = mock((url: string, init?: RequestInit) => {
    if (String(url).endsWith("/api/shortcuts") && init?.method === "POST") {
      return Promise.resolve(
        new Response(JSON.stringify({ error: "only http and https URLs can be launched" }), {
          status: 400,
        }),
      );
    }
    return Promise.resolve(new Response(null, { status: 204 }));
  }) as unknown as typeof fetch;
  renderWith([]);
  fireEvent.click(screen.getByLabelText("Add a shortcut"));
  fireEvent.change(screen.getByLabelText("URL"), { target: { value: "github.com" } });
  fireEvent.submit(screen.getByLabelText("URL").closest("form") as HTMLFormElement);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("only http and https URLs can be launched");
  expect(screen.getByLabelText("URL")).toBeTruthy();
});

test("a successful add closes the dialog", async () => {
  globalThis.fetch = mock((_url: string, init?: RequestInit) =>
    Promise.resolve(
      init?.method === "POST"
        ? new Response(JSON.stringify({ shortcuts: [] }), { status: 200 })
        : new Response(null, { status: 204 }),
    ),
  ) as unknown as typeof fetch;
  renderWith([]);
  fireEvent.click(screen.getByLabelText("Add a shortcut"));
  fireEvent.change(screen.getByLabelText("URL"), { target: { value: "https://example.com" } });
  fireEvent.submit(screen.getByLabelText("URL").closest("form") as HTMLFormElement);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(screen.queryByLabelText("URL")).toBeNull();
});

test("after a keyboard Remove, focus moves to the next shortcut, then the add button", async () => {
  let list = [
    { id: "a", kind: "app", target: "A", category: "X", pinned: false, name: "Alpha" },
    { id: "b", kind: "app", target: "B", category: "X", pinned: false, name: "Beta" },
  ] as ShortcutView[];
  globalThis.fetch = mock((url: string, init?: RequestInit) => {
    if (init?.method === "DELETE") {
      const id = String(url).split("/").pop();
      list = list.filter((s) => s.id !== id);
      return Promise.resolve(new Response(JSON.stringify({ shortcuts: list }), { status: 200 }));
    }
    return Promise.resolve(new Response(null, { status: 204 }));
  }) as unknown as typeof fetch;
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
  renderWith(list);
  fireEvent.click(screen.getByLabelText("Edit shortcuts"));
  const removeAlpha = screen.getByLabelText("Remove Alpha");
  removeAlpha.focus();
  fireEvent.click(removeAlpha);
  await settle();
  expect(screen.queryByLabelText("Remove Alpha")).toBeNull();
  expect(document.activeElement).toBe(screen.getByLabelText("Edit Beta"));
  fireEvent.click(screen.getByLabelText("Remove Beta"));
  await settle();
  expect(screen.queryByLabelText("Remove Beta")).toBeNull();
  expect(document.activeElement).toBe(screen.getByLabelText("Add a shortcut"));
});

test("Escape leaves edit mode", () => {
  renderWith(oneUrl);
  fireEvent.click(screen.getByLabelText("Edit shortcuts"));
  expect(screen.getByLabelText("Done editing")).toBeTruthy();
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.getByLabelText("Edit shortcuts")).toBeTruthy();
});

test("a non-http url shortcut neither navigates nor records a use", async () => {
  renderWith([
    { id: "bad", kind: "url", target: "javascript:alert(1)", category: "X", pinned: false, name: "Bad" },
  ]);
  fireEvent.click(screen.getByLabelText("Launch Bad"));
  await Promise.resolve();
  expect(recorded).toEqual([]);
});

test("the letter avatar shows a whole emoji, not half a surrogate pair", () => {
  expect(firstGrapheme("😀 Fun")).toBe("😀");
  expect(firstGrapheme("figma")).toBe("f");
  const { container } = render(
    <ShortcutIcon
      shortcut={{ id: "e", kind: "app", target: "E", category: "X", pinned: false, name: "😀 Fun" }}
    />,
  );
  expect(container.textContent).toBe("😀");
});

test("saving an edited shortcut never sends the daemon-served favicon path as iconUrl", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } } });
  queryClient.setQueryData(["config"], { settings: {} });
  queryClient.setQueryData(["apps"], { apps: [] });
  render(
    <QueryClientProvider client={queryClient}>
      <ShortcutForm
        busy={false}
        shortcut={{ id: "a", kind: "url", target: "https://github.com", category: "Dev", pinned: false, name: "GitHub", iconUrl: "/api/shortcuts/icons/abc.png" }}
        existingCategories={["Dev"]}
        onSubmit={(input) => {
          calls.push(input as unknown as Record<string, unknown>);
        }}
      />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Octo" } });
  fireEvent.submit(screen.getByLabelText("Name").closest("form") as HTMLFormElement);
  await waitFor(() => expect(calls.length).toBe(1));
  expect("iconUrl" in calls[0]).toBe(false);
  expect("icon" in calls[0]).toBe(false);
  expect(calls[0].name).toBe("Octo");
});

test("Clear icon on a shortcut with a cached custom icon removes the picker value", async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } } });
  queryClient.setQueryData(["config"], { settings: {} });
  queryClient.setQueryData(["apps"], { apps: [] });
  render(
    <QueryClientProvider client={queryClient}>
      <ShortcutForm
        busy={false}
        shortcut={{ id: "a", kind: "url", target: "https://github.com", category: "Dev", pinned: false, name: "GitHub", iconUrl: "/api/shortcuts/icons/abc.png" }}
        existingCategories={["Dev"]}
        onSubmit={() => {}}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByLabelText("Clear icon"));
  await waitFor(() => expect(screen.queryByLabelText("Clear icon")).toBeNull());
});
