import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { WidgetInfo, WidgetManifest, WidgetsResponse } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Dashboard } from "@web/components/dashboard";
import { useUiStore } from "@web/store/ui";

const origFetch = globalThis.fetch;
let urls: string[] = [];

beforeEach(() => {
  urls = [];
  localStorage.clear();
  // The sweep switch lives in the store: another test file may have left it off.
  useUiStore.setState({ showClockSweep: true });
  // Nothing reaches the network. Every call is recorded and gets an empty answer.
  globalThis.fetch = ((url: string) => {
    urls.push(String(url));
    return Promise.resolve(new Response("{}"));
  }) as unknown as typeof fetch;
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  useUiStore.setState({ previewHiddenTiles: null });
  globalThis.fetch = origFetch;
});

const ALL = ["todo", "localhost", "quick-launch", "weather", "now-playing", "shortcuts"];
const BALANCED = ["localhost", "now-playing", "quick-launch"];

function widget(id: string, manifest: Partial<WidgetManifest> = {}): WidgetInfo {
  return {
    id,
    manifest: { title: `Widget ${id}`, ...manifest },
    enabled: true,
    frameUrl: `/widgets/${id}/frame?v=1`,
    error: null,
  };
}

/** Render the dashboard. `hiddenTiles: undefined` is an old config with no such field. */
function setup(
  hiddenTiles: string[] | undefined,
  { widgets = [], seed = true }: { widgets?: WidgetInfo[]; seed?: boolean } = {},
) {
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
      showClockSweep: true,
      disabledWidgets: [],
      ...(hiddenTiles ? { hiddenTiles } : {}),
    },
  });
  if (seed) {
    client.setQueryData(["shortcuts"], { shortcuts: [] });
    client.setQueryData(["todos"], { todos: [] });
    client.setQueryData(["services"], { services: [] });
    client.setQueryData(["weather"], { weather: null });
    client.setQueryData(["nowplaying"], { track: null });
  }
  client.setQueryData<WidgetsResponse>(["widgets"], { dir: "/rice/widgets", widgets });
  const view = render(
    <QueryClientProvider client={client}>
      <Dashboard onSettingsOpen={() => {}} />
    </QueryClientProvider>,
  );
  return { client, ...view };
}

const TILES = ["todo", "services", "pinned", "weather", "now-playing", "shortcuts"];
const present = (c: HTMLElement) => TILES.filter((t) => c.querySelector(`.tile-${t}`) !== null);
/** The tick-mark ring of the clock sweep (the other SVGs on the card are button icons). */
const TICKS = ".tile-clock svg[preserveAspectRatio]";
const bento = (c: HTMLElement) => c.querySelector(".bento") as HTMLElement;

test("an old config with no hiddenTiles renders the Full look: every tile, nothing hidden", async () => {
  const { container } = setup(undefined);
  await act(async () => {});
  expect(bento(container).getAttribute("data-look")).toBe("full");
  expect(present(container)).toEqual(TILES);
  expect(container.querySelectorAll(".tile-clock")).toHaveLength(1);
  // The sweep is on in this config, so Full draws the tick marks.
  expect(container.querySelector(TICKS)).not.toBeNull();
});

test("an empty hiddenTiles list is also Full", async () => {
  const { container } = setup([]);
  await act(async () => {});
  expect(bento(container).getAttribute("data-look")).toBe("full");
  expect(present(container)).toEqual(TILES);
});

test("Balanced shows To do, the clock, Weather and Shortcuts and nothing else", async () => {
  const { container } = setup(BALANCED);
  await act(async () => {});
  expect(bento(container).getAttribute("data-look")).toBe("balanced");
  expect(present(container)).toEqual(["todo", "weather", "shortcuts"]);
  expect(container.querySelectorAll(".tile-clock")).toHaveLength(1);
  expect(bento(container).getAttribute("data-layout")).toBe("lcr");
  expect(bento(container).getAttribute("data-stack")).toBe("t");
  expect(container.querySelector(".bento-centre-top")?.getAttribute("data-count")).toBe("1");
});

test("any other mix is Custom and an empty column is not rendered", async () => {
  const { container } = setup(["todo", "localhost", "shortcuts"]);
  await act(async () => {});
  expect(bento(container).getAttribute("data-look")).toBe("custom");
  expect(bento(container).getAttribute("data-layout")).toBe("c");
  expect(container.querySelector(".bento-left")).toBeNull();
  expect(container.querySelector(".bento-right")).toBeNull();
  expect(present(container)).toEqual(["pinned", "weather", "now-playing"]);
});

test("Calm shows only the clock card, with no tick marks, and still has the Settings button", async () => {
  const { container } = setup(ALL);
  await act(async () => {});
  expect(bento(container).getAttribute("data-look")).toBe("calm");
  expect(present(container)).toEqual([]);
  expect(container.querySelectorAll(".tile-clock")).toHaveLength(1);
  // showClockSweep is true in the config: the look hides the ticks without changing the setting.
  expect(container.querySelector(TICKS)).toBeNull();
  // Settings stays in the page and in the Tab order: it is only transparent until the user acts.
  const settings = screen.getByRole("button", { name: "Open settings" });
  expect(settings.getAttribute("tabindex")).not.toBe("-1");
  expect(settings.closest("[hidden], [aria-hidden='true'], [inert]")).toBeNull();
  settings.focus();
  expect(document.activeElement).toBe(settings);
  expect(container.querySelector(".search-bar-wrap input")).not.toBeNull();
});

test("Calm does not focus the search bar on load, other looks still do", async () => {
  const calm = setup(ALL);
  await act(async () => {});
  expect(document.activeElement?.tagName).not.toBe("INPUT");
  calm.unmount();
  setup(undefined);
  await act(async () => {});
  expect(document.activeElement?.tagName).toBe("INPUT");
});

test("a hidden tile asks for no data, and a visible one does", async () => {
  setup(ALL, { seed: false });
  await act(async () => {});
  for (const gone of ["/api/todos", "/api/weather", "/api/nowplaying"]) {
    expect(urls).not.toContain(gone);
  }
  cleanup();
  urls = [];
  setup(undefined, { seed: false });
  await act(async () => {});
  for (const asked of ["/api/todos", "/api/weather", "/api/nowplaying"]) {
    expect(urls).toContain(asked);
  }
});

test("a widget that replaces a hidden tile is hidden too", async () => {
  const { container } = setup(["todo"], {
    widgets: [widget("mytodo", { replaces: "todo" }), widget("myweather", { replaces: "weather" })],
  });
  await act(async () => {});
  expect(screen.queryByTitle("Widget mytodo")).toBeNull();
  expect(container.querySelector(".tile-widget-mytodo")).toBeNull();
  expect(container.querySelector(".tile-todo")).toBeNull();
  // A widget for a tile that is still on shows as before.
  expect(await screen.findByTitle("Widget myweather")).toBeTruthy();
});

test("a widget that joins a column always shows, even in Calm", async () => {
  const { container } = setup(ALL, { widgets: [widget("news", { slot: "right" })] });
  expect(await screen.findByTitle("Widget news")).toBeTruthy();
  expect(container.querySelector(".bento-right .tile-widget-news")).not.toBeNull();
  expect(bento(container).getAttribute("data-layout")).toBe("cr");
});

test("the preview from the welcome card overrides the saved list", async () => {
  const { container } = setup(undefined);
  await act(async () => {});
  expect(present(container)).toEqual(TILES);
  await act(async () => {
    useUiStore.getState().setPreviewHiddenTiles(ALL as never);
  });
  expect(bento(container).getAttribute("data-look")).toBe("calm");
  expect(present(container)).toEqual([]);
});

test("the last saved list is used on first paint, before the config arrives", async () => {
  localStorage.setItem("portyx.hiddenTiles", JSON.stringify(ALL));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  const { container } = render(
    <QueryClientProvider client={client}>
      <Dashboard onSettingsOpen={() => {}} />
    </QueryClientProvider>,
  );
  expect(bento(container).getAttribute("data-look")).toBe("calm");
  expect(present(container)).toEqual([]);
});

// --- Calm wake: the search bar and the controls come back on pointer move or focus -------------

test("Calm: a pointer move wakes the page, 3 s of idle puts it back to rest", async () => {
  let now = 1000;
  const realNow = performance.now.bind(performance);
  performance.now = () => now;
  // The wake timer is taken over while `capture` is on; React and the rest keep the real timer.
  let capture = false;
  const fake = new Map<object, () => void>();
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  globalThis.setTimeout = ((fn: () => void, ms?: number) => {
    if (!capture) return realSet(fn, ms);
    const id = {};
    fake.set(id, fn);
    return id as unknown as ReturnType<typeof setTimeout>;
  }) as typeof setTimeout;
  globalThis.clearTimeout = ((id?: ReturnType<typeof setTimeout>) => {
    if (typeof id === "object" && fake.has(id as object)) fake.delete(id as object);
    else realClear(id);
  }) as typeof clearTimeout;
  const fire = () => {
    capture = true;
    const [id, fn] = [...fake.entries()][0] ?? [];
    if (id) fake.delete(id);
    fn?.();
    capture = false;
  };
  try {
    const { container } = setup(ALL);
    await act(async () => {});
    expect(bento(container).hasAttribute("data-awake")).toBe(false);
    capture = true;
    fireEvent.pointerMove(window);
    capture = false;
    expect(bento(container).hasAttribute("data-awake")).toBe(true);
    expect(fake.size).toBe(1);
    // It moves again 1 s later: the 3 s count starts again from there.
    now += 1000;
    fireEvent.pointerMove(window);
    now += 2500; // 2.5 s after the last move: still awake, the timer waits for the rest
    fire();
    expect(bento(container).hasAttribute("data-awake")).toBe(true);
    now += 600; // 3.1 s after the last move
    fire();
    expect(bento(container).hasAttribute("data-awake")).toBe(false);
    // Keyboard focus wakes it too.
    capture = true;
    fireEvent.focusIn(screen.getByRole("button", { name: "Open settings" }));
    capture = false;
    expect(bento(container).hasAttribute("data-awake")).toBe(true);
  } finally {
    capture = false;
    performance.now = realNow;
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
  }
});

test("outside Calm no wake listener runs and no data-awake is set", async () => {
  const { container } = setup(BALANCED);
  await act(async () => {});
  fireEvent.pointerMove(window);
  expect(bento(container).hasAttribute("data-awake")).toBe(false);
});

test("leaving Calm removes the wake state", async () => {
  const { container } = setup(ALL);
  await act(async () => {});
  fireEvent.pointerMove(window);
  expect(bento(container).hasAttribute("data-awake")).toBe(true);
  await act(async () => {
    useUiStore.getState().setPreviewHiddenTiles([]);
  });
  expect(bento(container).hasAttribute("data-awake")).toBe(false);
});

// --- The CSS contract of Calm ---------------------------------------------------------------

const css = readFileSync(join(import.meta.dir, "..", "index.css"), "utf8");
const calmRules = css.slice(css.indexOf("/* Calm: the quiet page."));

test("Calm fades the search bar and controls with opacity, never display or visibility", () => {
  expect(calmRules).toMatch(/\.search-bar-wrap\)\s*\{\s*opacity: 0;/);
  const hideRule =
    calmRules.match(/:is\(\.controls-strip, \.search-bar-wrap\)\s*\{[^}]*\}/)?.[0] ?? "";
  expect(hideRule).not.toMatch(/display:\s*none|visibility:\s*hidden/);
  // They come back on a pointer move (data-awake) and on keyboard focus.
  expect(calmRules).toMatch(/\[data-awake\][^{]*\{[^}]*opacity: 1/);
  expect(calmRules).toMatch(/:focus-within\s*\{[^}]*opacity: 1/);
});

test("Calm respects reduced motion: the fade has no transition", () => {
  expect(calmRules).toMatch(
    /prefers-reduced-motion: reduce\) \{[^}]*search-bar-wrap\)\s*\{\s*transition: none;/,
  );
});

// --- Looks never beat a theme.css rule, and Full has no look rule -----------------------------

/** Every selector of the look rules in index.css (comments and @-rules removed). */
function lookSelectors(): string[] {
  const from = css.indexOf("/* --- Looks (Settings > Layout)");
  const to = css.indexOf("/* --- Glass surface");
  const calmGlass = css.indexOf(":where(.bento[data-look=\"calm\"]) .tile-clock {", to);
  const text = (css.slice(from, to) + css.slice(calmGlass, css.indexOf("}", calmGlass) + 1))
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const out: string[] = [];
  for (const m of text.matchAll(/(?:^|[};{])\s*([^{};@]+)\{/g)) {
    // Split the list on top-level commas only.
    let depth = 0;
    let cur = "";
    for (const ch of m[1]) {
      if (ch === "(" || ch === "[") depth++;
      if (ch === ")" || ch === "]") depth--;
      if (ch === "," && depth === 0) {
        out.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
  }
  return out.filter(Boolean);
}

/** The class/attribute/pseudo-class weight (b) of a selector. `:where` counts 0, `:is`/`:not` the heaviest argument. */
function weight(sel: string): number {
  let total = 0;
  let i = 0;
  while (i < sel.length) {
    const rest = sel.slice(i);
    const fn = rest.match(/^:(where|is|not|has)\(/);
    if (fn) {
      let depth = 1;
      let j = fn[0].length;
      while (j < rest.length && depth > 0) {
        if (rest[j] === "(") depth++;
        if (rest[j] === ")") depth--;
        j++;
      }
      const inner = rest.slice(fn[0].length, j - 1);
      if (fn[1] !== "where") {
        total += Math.max(...inner.split(",").map((a) => weight(a.trim())));
      }
      i += j;
    } else if (/^(\.[\w-]+|\[[^\]]*\]|:[\w-]+)/.test(rest)) {
      total += 1;
      i += (rest.match(/^(\.[\w-]+|\[[^\]]*\]|:[\w-]+)/) as RegExpMatchArray)[0].length;
    } else i += 1;
  }
  return total;
}

test("every look rule is no stronger than a plain class rule, so a theme.css rule wins", () => {
  const sels = lookSelectors();
  expect(sels.length).toBeGreaterThan(20);
  for (const s of sels) expect([s, weight(s)]).toEqual([s, Math.min(weight(s), 1)]);
  // The link of theme.css is added last in <head>, so an equal weight wins by order.
  expect(weight(".bento-left")).toBe(1);
  expect(weight(':where(.bento:not([data-look="full"])) .bento-left:where(:not([data-widgets]))')).toBe(1);
});

test("a theme-style rule wins over the look in Balanced, Custom and Full", async () => {
  // Cascade check on the page: the look rule must not match the class a theme styles at higher weight.
  const sels = lookSelectors().filter((s) => /bento-left/.test(s));
  expect(sels.length).toBeGreaterThan(0);
  for (const s of sels) expect(weight(s)).toBeLessThanOrEqual(weight(".bento-left"));
  for (const hidden of [BALANCED, ["todo", "localhost", "shortcuts"], []]) {
    const { container, unmount } = setup(hidden);
    await act(async () => {});
    const left = container.querySelector(".bento-left");
    // The theme rule `.bento-left { grid-template-rows: 2fr 1fr }` has weight 1, the same as every
    // look selector that can reach this element, and comes later: it wins.
    for (const s of sels) if (left?.matches(s)) expect(weight(s)).toBeLessThanOrEqual(1);
    unmount();
  }
});

test("Full has no look rule: no look selector matches any element", async () => {
  const { container } = setup([]);
  await act(async () => {});
  expect(bento(container).getAttribute("data-look")).toBe("full");
  const sels = lookSelectors().filter((s) => !s.startsWith("@"));
  for (const s of sels) {
    let hits: Element[] = [];
    try {
      hits = [...container.querySelectorAll(s)];
    } catch {
      // A selector this DOM cannot parse is covered by the weight test above.
    }
    expect([s, hits.length]).toEqual([s, 0]);
  }
});
