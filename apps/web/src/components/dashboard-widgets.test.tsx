import { afterEach, beforeEach, expect, test } from "bun:test";
import type { WidgetInfo, WidgetManifest, WidgetsResponse } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Dashboard } from "@web/components/dashboard";
import { useUiStore } from "@web/store/ui";
import { setWidgetImporter } from "@web/widgets/widget-module";

afterEach(cleanup);

const origFetch = globalThis.fetch;
let modules: Record<string, unknown> = {};

beforeEach(() => {
  modules = {};
  // Nothing here reaches the network: every query is seeded, any other call gets an empty answer.
  globalThis.fetch = (() => Promise.resolve(new Response("{}"))) as unknown as typeof fetch;
  setWidgetImporter((url) =>
    url in modules ? Promise.resolve(modules[url]) : Promise.reject(new Error("not found")),
  );
});

afterEach(() => {
  globalThis.fetch = origFetch;
  setWidgetImporter(null);
});

function widget(
  id: string,
  manifest: Partial<WidgetManifest> = {},
  rest: Partial<WidgetInfo> = {},
): WidgetInfo {
  modules[`/widgets/${id}.js?v=1`] = { default: () => <p>body of {id}</p> };
  return {
    id,
    manifest: { title: `Widget ${id}`, ...manifest },
    enabled: true,
    moduleUrl: `/widgets/${id}.js?v=1`,
    error: null,
    ...rest,
  };
}

function setup(widgets: WidgetInfo[] | null, onSettingsOpen: () => void = () => {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  client.setQueryData(["config"], {
    shortcuts: [],
    services: [],
    settings: {
      theme: "dark",
      searchHistory: true,
      displayName: "Luke",
      location: { label: "Prague", latitude: 50.08, longitude: 14.43, timezone: "Europe/Prague" },
      intervals: {},
      tabPriority: ["search", "shortcuts"],
      showShortcutLabels: true,
      showClockSweep: false,
      disabledWidgets: [],
    },
  });
  client.setQueryData(["shortcuts"], { shortcuts: [] });
  client.setQueryData(["todos"], { todos: [] });
  client.setQueryData(["services"], { services: [] });
  client.setQueryData(["weather"], { weather: null });
  client.setQueryData(["nowplaying"], { track: null });
  if (widgets) client.setQueryData<WidgetsResponse>(["widgets"], { dir: "/rice/widgets", widgets });
  const view = render(
    <QueryClientProvider client={client}>
      <Dashboard onSettingsOpen={onSettingsOpen} />
    </QueryClientProvider>,
  );
  return { client, ...view };
}

const column = (container: HTMLElement, name: string) => {
  const el = container.querySelector(`.${name}`);
  if (!el) throw new Error(`no .${name}`);
  return el;
};
const lastTile = (el: Element) => el.lastElementChild;

test("with no widgets the built-in tiles render as before and the right column is plain", async () => {
  const { container } = setup([]);
  await act(async () => {});
  for (const cls of ["todo", "services", "pinned", "weather", "now-playing", "shortcuts"]) {
    expect(container.querySelectorAll(`.tile-${cls}`)).toHaveLength(1);
  }
  expect(container.querySelector(".tile-widget") === null).toBe(true);
  expect(column(container, "bento-right").hasAttribute("data-widgets")).toBe(false);
  // The shortcuts tile is the only child of the right wrapper.
  expect(column(container, "bento-right").children).toHaveLength(1);
});

test("a widget that replaces a tile renders in its place and the built-in tile is not rendered", async () => {
  const { container } = setup([widget("mytodo", { replaces: "todo" })]);
  await screen.findByText("body of mytodo");
  const todo = container.querySelectorAll(".tile-todo");
  expect(todo).toHaveLength(1);
  expect(todo[0]?.classList.contains("tile-widget-mytodo")).toBe(true);
  // It sits first in the left rail, where the to-do tile was, above the localhost tile.
  expect(column(container, "bento-left").firstElementChild).toBe(todo[0] as Element);
  expect(screen.queryByText("To Do")).toBeNull();
  expect(container.querySelectorAll(".tile-services")).toHaveLength(1);
});

test("replaces works for each replaceable tile and keeps the other built-in tiles", async () => {
  const cases = [
    ["localhost", "tile-services"],
    ["quick-launch", "tile-pinned"],
    ["weather", "tile-weather"],
    ["now-playing", "tile-now-playing"],
    ["shortcuts", "tile-shortcuts"],
  ] as const;
  for (const [replaces, cls] of cases) {
    const { container, unmount } = setup([widget("w", { replaces })]);
    await screen.findByText("body of w");
    const tiles = container.querySelectorAll(`.${cls}`);
    expect(tiles).toHaveLength(1);
    expect(tiles[0]?.classList.contains("tile-widget")).toBe(true);
    expect(container.querySelectorAll(".tile-clock")).toHaveLength(1);
    unmount();
    cleanup();
  }
});

test("a widget with no slot joins the end of the right column and the column becomes a stack", async () => {
  const { container } = setup([widget("news")]);
  await screen.findByText("body of news");
  const right = column(container, "bento-right");
  expect(right.hasAttribute("data-widgets")).toBe(true);
  expect(lastTile(right)?.classList.contains("tile-widget-news")).toBe(true);
  expect(right.firstElementChild?.classList.contains("tile-shortcuts")).toBe(true);
  expect(lastTile(right)?.getAttribute("data-widget-slot")).toBe("right");
});

test("slot left and centre join the end of those columns", async () => {
  const { container } = setup([widget("l", { slot: "left" }), widget("c", { slot: "centre" })]);
  await screen.findByText("body of l");
  await screen.findByText("body of c");
  expect(lastTile(column(container, "bento-left"))?.classList.contains("tile-widget-l")).toBe(true);
  expect(lastTile(column(container, "bento-centre"))?.classList.contains("tile-widget-c")).toBe(
    true,
  );
  expect(column(container, "bento-right").hasAttribute("data-widgets")).toBe(false);
});

test("several widgets keep the daemon order in their column", async () => {
  const { container } = setup([widget("a", { slot: "left" }), widget("b", { slot: "left" })]);
  await screen.findByText("body of b");
  const tiles = [...column(container, "bento-left").children].map((el) => el.className);
  expect(tiles.at(-2)).toContain("tile-widget-a");
  expect(tiles.at(-1)).toContain("tile-widget-b");
});

test("a disabled widget renders nothing and its replaced tile comes back", async () => {
  const { container } = setup([widget("off", { replaces: "todo" }, { enabled: false })]);
  await act(async () => {});
  expect(container.querySelector(".tile-widget") === null).toBe(true);
  expect(screen.getByText("To Do")).toBeTruthy();
});

test("a widget with an error shows its error card in its place", async () => {
  const { container } = setup([
    widget(
      "bad",
      { replaces: "weather" },
      { moduleUrl: null, error: "tile.tsx: unexpected end of file." },
    ),
  ]);
  await act(async () => {});
  const tile = container.querySelector(".tile-weather");
  expect(tile?.classList.contains("tile-widget-bad")).toBe(true);
  expect(tile?.textContent).toContain("tile.tsx: unexpected end of file.");
});

test("a widgets update (as pushed over SSE) adds and removes tiles without a reload", async () => {
  const { client, container } = setup([]);
  await act(async () => {});
  expect(container.querySelector(".tile-widget") === null).toBe(true);
  await act(async () => {
    client.setQueryData<WidgetsResponse>(["widgets"], {
      dir: "/rice/widgets",
      widgets: [widget("live", { replaces: "now-playing" })],
    });
  });
  await screen.findByText("body of live");
  expect(container.querySelectorAll(".tile-now-playing")).toHaveLength(1);
  expect(screen.queryByText("Now Playing")).toBeNull();
  await act(async () => {
    client.setQueryData<WidgetsResponse>(["widgets"], { dir: "/rice/widgets", widgets: [] });
  });
  // A boolean, not the element: a failed poll would otherwise print the whole DOM each time.
  await waitFor(() => expect(container.querySelector(".tile-widget") === null).toBe(true));
  expect(screen.getByText("Nothing Playing")).toBeTruthy();
});

test("a new module URL pushed for a widget swaps its content in place", async () => {
  const first = widget("hot");
  const { client, container } = setup([first]);
  await screen.findByText("body of hot");
  modules["/widgets/hot.js?v=2"] = { default: () => <p>hot v2</p> };
  await act(async () => {
    client.setQueryData<WidgetsResponse>(["widgets"], {
      dir: "/rice/widgets",
      widgets: [{ ...first, moduleUrl: "/widgets/hot.js?v=2" }],
    });
  });
  await screen.findByText("hot v2");
  expect(container.querySelectorAll(".tile-widget-hot")).toHaveLength(1);
});

test("a widget that replaces the clock swaps only the face: search bar, controls and Settings stay", async () => {
  const opened: number[] = [];
  const { container } = setup([widget("face", { replaces: "clock" })], () => opened.push(1));
  await screen.findByText("body of face");
  const card = container.querySelectorAll(".tile-clock");
  expect(card).toHaveLength(1);
  const el = card[0] as Element;
  // The card keeps the clock cell and gains the widget classes and the replaces marker.
  expect(el.classList.contains("tile-widget")).toBe(true);
  expect(el.classList.contains("tile-widget-face")).toBe(true);
  expect(el.getAttribute("data-widget-replaces")).toBe("clock");
  expect(el.hasAttribute("data-widget-slot")).toBe(false);
  // The face (greeting, time, date) is gone; the widget body is in the card.
  expect(el.querySelector(".clock-time") === null).toBe(true);
  expect(el.querySelector(".clock-greeting") === null).toBe(true);
  expect(el.textContent).toContain("body of face");
  // The search bar and the controls strip stay, with the Settings button.
  expect(el.querySelector(".search-bar") === null).toBe(false);
  expect(el.querySelector(".controls-strip") === null).toBe(false);
  fireEvent.click(screen.getByLabelText("Open settings"));
  expect(opened).toHaveLength(1);
});

test("with the clock face replaced the sweep is hidden, and it shows when the face is not replaced", async () => {
  useUiStore.setState({ showClockSweep: true });
  try {
    const plain = setup([]);
    await act(async () => {});
    expect(plain.container.querySelector(".tile-clock line[vector-effect]") === null).toBe(false);
    expect(plain.container.querySelector(".clock-time") === null).toBe(false);
    plain.unmount();
    cleanup();

    const { container } = setup([widget("face", { replaces: "clock" })]);
    await screen.findByText("body of face");
    expect(container.querySelector(".tile-clock line[vector-effect]") === null).toBe(true);
  } finally {
    useUiStore.setState({ showClockSweep: false });
  }
});

test("a disabled clock widget leaves the clock face as it was", async () => {
  const { container } = setup([widget("face", { replaces: "clock" }, { enabled: false })]);
  await act(async () => {});
  expect(container.querySelector(".clock-time") === null).toBe(false);
  expect(container.querySelector(".tile-widget") === null).toBe(true);
});

test("a column with added widgets carries data-widgets, so CSS can give it row minimums and scroll", async () => {
  const none = setup([]);
  await act(async () => {});
  for (const name of ["bento-left", "bento-centre", "bento-right"]) {
    expect(column(none.container, name).hasAttribute("data-widgets")).toBe(false);
  }
  none.unmount();
  const { container } = setup([widget("l", { slot: "left" }), widget("c", { slot: "centre" })]);
  await screen.findByText("body of l");
  expect(column(container, "bento-left").hasAttribute("data-widgets")).toBe(true);
  expect(column(container, "bento-centre").hasAttribute("data-widgets")).toBe(true);
  expect(column(container, "bento-right").hasAttribute("data-widgets")).toBe(false);
});
