import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { WIDGET_KIT_GLOBAL, type WidgetInfo } from "@shared";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { WidgetProps } from "@web/widgets/kit";
import { useFetchJson } from "@web/widgets/kit";
import { setWidgetImporter } from "@web/widgets/widget-module";
import { WidgetTile } from "@web/widgets/widget-tile";
import type { ComponentType } from "react";

afterEach(cleanup);

function info(id: string, rest: Partial<WidgetInfo> = {}): WidgetInfo {
  return {
    id,
    manifest: { title: `Title ${id}` },
    enabled: true,
    moduleUrl: `/widgets/${id}.js?v=1`,
    error: null,
    ...rest,
  };
}

/** The module import is replaced: `modules` maps a module URL to what `import()` would give. */
let modules: Record<string, unknown> = {};
let imported: string[] = [];
let kitAtImport: unknown[] = [];

beforeEach(() => {
  modules = {};
  imported = [];
  kitAtImport = [];
  delete (window as unknown as Record<string, unknown>)[WIDGET_KIT_GLOBAL];
  setWidgetImporter((url) => {
    imported.push(url);
    kitAtImport.push((window as unknown as Record<string, unknown>)[WIDGET_KIT_GLOBAL]);
    return url in modules ? Promise.resolve(modules[url]) : Promise.reject(new Error("not found"));
  });
});

afterEach(() => setWidgetImporter(null));

const Hello: ComponentType<WidgetProps> = ({ id, title }) => (
  <p>
    hello {id} / {title}
  </p>
);

test("imports the module and renders its default export in a glass tile with the manifest title", async () => {
  modules["/widgets/btc.js?v=1"] = { default: Hello };
  const { container } = render(<WidgetTile widget={info("btc")} slot="right" />);
  await screen.findByText("hello btc / Title btc");
  expect(imported).toEqual(["/widgets/btc.js?v=1"]);
  const tile = container.querySelector("section");
  expect(tile?.className).toContain("glass");
  expect(tile?.className).toContain("tile-widget");
  expect(tile?.className).toContain("tile-widget-btc");
  expect(tile?.getAttribute("data-widget-slot")).toBe("right");
  expect(screen.getByText("Title btc")).toBeTruthy();
});

test("the kit is on the window before the module is imported", async () => {
  modules["/widgets/a.js?v=1"] = { default: Hello };
  render(<WidgetTile widget={info("a")} />);
  await screen.findByText(/hello a/);
  expect(kitAtImport[0]).toBeDefined();
});

test("the header shows the manifest icon", async () => {
  modules["/widgets/a.js?v=1"] = { default: Hello };
  const { container } = render(
    <WidgetTile widget={info("a", { manifest: { title: "A", icon: "lucide:Cloud" } })} />,
  );
  await screen.findByText(/hello a/);
  expect(container.querySelector("[data-icon-mask]")?.getAttribute("data-icon-mask")).toContain(
    "Cloud",
  );
});

test("a replacing widget carries the replaced tile's class and data attribute", async () => {
  modules["/widgets/mytodo.js?v=1"] = { default: Hello };
  const { container } = render(<WidgetTile widget={info("mytodo")} replaces="localhost" />);
  await screen.findByText(/hello mytodo/);
  const tile = container.querySelector("section");
  expect(tile?.className).toContain("tile-services");
  expect(tile?.className).toContain("tile-widget-mytodo");
  expect(tile?.getAttribute("data-widget-replaces")).toBe("localhost");
  expect(tile?.getAttribute("data-widget-slot")).toBeNull();
});

test("a new moduleUrl imports again and renders the new component without a remount of the tile", async () => {
  modules["/widgets/w.js?v=1"] = { default: () => <p>version one</p> };
  modules["/widgets/w.js?v=2"] = { default: () => <p>version two</p> };
  const { rerender, container } = render(<WidgetTile widget={info("w")} />);
  await screen.findByText("version one");
  const tile = container.querySelector("section");
  rerender(<WidgetTile widget={info("w", { moduleUrl: "/widgets/w.js?v=2" })} />);
  await screen.findByText("version two");
  expect(screen.queryByText("version one")).toBeNull();
  expect(imported).toEqual(["/widgets/w.js?v=1", "/widgets/w.js?v=2"]);
  expect(container.querySelector("section")).toBe(tile);
});

test("the same moduleUrl is not imported again on a re-render", async () => {
  modules["/widgets/w.js?v=1"] = { default: Hello };
  const { rerender } = render(<WidgetTile widget={info("w")} />);
  await screen.findByText(/hello w/);
  rerender(<WidgetTile widget={info("w", { manifest: { title: "Renamed" } })} />);
  await screen.findByText("Renamed");
  expect(imported).toHaveLength(1);
});

test("a daemon error shows the error card with the message and imports nothing", () => {
  render(
    <WidgetTile
      widget={info("bad", { moduleUrl: null, error: "tile.tsx line 3: Unexpected token." })}
    />,
  );
  expect(screen.getByRole("alert").textContent).toContain("tile.tsx line 3: Unexpected token.");
  expect(screen.getByText("Title bad")).toBeTruthy();
  expect(imported).toEqual([]);
});

test("a widget with an error and a module URL still shows the error, not the widget", () => {
  modules["/widgets/e.js?v=1"] = { default: Hello };
  render(<WidgetTile widget={info("e", { error: "widget.json: unknown key." })} />);
  expect(screen.getByRole("alert").textContent).toContain("widget.json: unknown key.");
  expect(imported).toEqual([]);
});

test("a widget with no manifest uses its id as the title", () => {
  render(
    <WidgetTile
      widget={info("nomanifest", { manifest: null, moduleUrl: null, error: "No manifest." })}
    />,
  );
  expect(screen.getByText("nomanifest")).toBeTruthy();
});

test("a module that fails to import shows the error card", async () => {
  render(<WidgetTile widget={info("gone")} />);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("The widget could not load: not found");
});

test("a module without a default export shows the error card", async () => {
  modules["/widgets/nodefault.js?v=1"] = { other: 1 };
  render(<WidgetTile widget={info("nodefault")} />);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("no default export");
});

test("a module URL outside /widgets/ is refused and never imported", async () => {
  render(<WidgetTile widget={info("x", { moduleUrl: "https://evil.example/x.js" })} />);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("module address is not valid");
  expect(imported).toEqual([]);
});

test("a widget that throws while rendering shows the error card with its message; the header stays", async () => {
  const err = spyOn(console, "error").mockImplementation(() => {});
  modules["/widgets/boom.js?v=1"] = {
    default: () => {
      throw new Error("x is not a function");
    },
  };
  render(<WidgetTile widget={info("boom")} />);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("x is not a function");
  expect(screen.getByText("Title boom")).toBeTruthy();
  err.mockRestore();
});

test("a failed widget recovers when a fixed module URL arrives", async () => {
  const err = spyOn(console, "error").mockImplementation(() => {});
  modules["/widgets/fix.js?v=1"] = {
    default: () => {
      throw new Error("broken");
    },
  };
  modules["/widgets/fix.js?v=2"] = { default: () => <p>fixed</p> };
  const { rerender } = render(<WidgetTile widget={info("fix")} />);
  await screen.findByText("broken", { exact: false });
  rerender(<WidgetTile widget={info("fix", { moduleUrl: "/widgets/fix.js?v=2" })} />);
  await screen.findByText("fixed");
  err.mockRestore();
});

test("Retry renders a flaky widget again", async () => {
  const err = spyOn(console, "error").mockImplementation(() => {});
  let broken = true;
  modules["/widgets/flaky.js?v=1"] = {
    default: () => {
      if (broken) throw new Error("not yet");
      return <p>recovered</p>;
    },
  };
  render(<WidgetTile widget={info("flaky")} />);
  await screen.findByText("not yet", { exact: false });
  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await screen.findByText("recovered");
  err.mockRestore();
});

test("useFetchJson inside a widget reads the widget id from its tile", async () => {
  const urls: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = ((url: string) => {
    urls.push(String(url));
    return Promise.resolve(new Response(JSON.stringify({ n: 7 })));
  }) as unknown as typeof fetch;
  modules["/widgets/rates.js?v=1"] = {
    default: () => {
      const { data } = useFetchJson<{ n: number }>("https://api.example.com/r");
      return <p>n = {data?.n ?? "…"}</p>;
    },
  };
  try {
    render(<WidgetTile widget={info("rates")} />);
    await screen.findByText("n = 7");
    expect(urls).toEqual([
      `/api/widgets/rates/fetch?url=${encodeURIComponent("https://api.example.com/r")}`,
    ]);
  } finally {
    globalThis.fetch = origFetch;
  }
  await act(async () => {});
});

test("the tile shows Loading until the import settles", async () => {
  let release: (m: unknown) => void = () => {};
  let asked = false;
  setWidgetImporter(() => {
    asked = true;
    return new Promise((r) => (release = r));
  });
  render(<WidgetTile widget={info("slow")} />);
  expect(screen.getByText("Loading…")).toBeTruthy();
  // The kit loads first (its own chunk), then the module import starts.
  await waitFor(() => expect(asked).toBe(true));
  release({ default: Hello });
  await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
  expect(screen.getByText(/hello slow/)).toBeTruthy();
});
