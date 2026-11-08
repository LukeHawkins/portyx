import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WIDGET_KIT_GLOBAL, WIDGET_RUNTIME_ASSET } from "@shared";
import { build } from "vite";
import { widgetRuntimeConfig } from "../../vite.widget-runtime";

/**
 * The real runtime bundle (Preact through preact/compat, the kit, the bootstrap), built the same way
 * `bun run build` builds it, and run inside a frame window of the test DOM. A frame window is a
 * separate global, so the bundle does not touch the other tests. What the frame posts to its parent
 * is read from the message events the test window gets.
 */

let dir = "";
let code = "";

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "portyx-runtime-"));
  await build(widgetRuntimeConfig(dir));
  code = readFileSync(join(dir, WIDGET_RUNTIME_ASSET), "utf8");
}, 60_000);

afterAll(() => rmSync(dir, { recursive: true, force: true }));

// --- the build output ---------------------------------------------------------

test("the build emits exactly one file, named WIDGET_RUNTIME_ASSET, with no hash", () => {
  expect(readdirSync(dir)).toEqual([WIDGET_RUNTIME_ASSET]);
  expect(WIDGET_RUNTIME_ASSET).toBe("widget-runtime.js");
});

test("it is one self-contained classic script: no module syntax, no imports, no chunks", () => {
  expect(code.startsWith("(function(){")).toBe(true);
  expect(code).not.toMatch(/^\s*(import|export)\s/m);
  expect(code).not.toMatch(/\bimport\s*\(/);
  expect(code).not.toMatch(/\bimport\.meta\b/);
  expect(code).not.toMatch(/\brequire\s*\(/);
  expect(code).not.toContain("sourceMappingURL");
});

test("it ships production Preact: no dev tools, no React, and a small size", () => {
  expect(code).not.toContain("__REACT_DEVTOOLS_GLOBAL_HOOK__");
  expect(code).not.toContain("react.transitional.element");
  expect(code).not.toContain("process.env");
  expect(statSync(join(dir, WIDGET_RUNTIME_ASSET)).size).toBeLessThan(40 * 1024);
});

test("it adds no stylesheet at run time: the frame CSP allows only the daemon's inline CSS", () => {
  expect(code).not.toContain("adoptedStyleSheets");
  expect(code).not.toContain("CSSStyleSheet");
  expect(code).not.toMatch(/createElement\(\s*[`"']style[`"']/);
  expect(code).not.toContain("insertRule");
});

// --- running it in a frame ----------------------------------------------------

interface Frame {
  win: Window & Record<string, unknown> & { eval: (code: string) => void };
  /** Messages the frame posted to its parent. */
  posted: Record<string, unknown>[];
  /** Send a message to the frame the way the page does. */
  send: (data: unknown) => void;
  /** The root element's HTML. */
  html: () => string;
}

const frames: HTMLIFrameElement[] = [];
let posted: Record<string, unknown>[] = [];
const onParent = (event: MessageEvent) => {
  if (event.data && typeof event.data === "object") posted.push(event.data);
};

/** A fresh frame window with the runtime loaded, and the widget set as `__portyxWidget`. */
async function frame(
  widget?: (kit: Record<string, never>) => unknown,
  beforeRun?: (win: Frame["win"]) => void,
): Promise<Frame> {
  window.addEventListener("message", onParent);
  const el = document.createElement("iframe");
  document.body.appendChild(el);
  frames.push(el);
  await new Promise((r) => setTimeout(r, 20));
  // Late messages of the frame before are gone by now: count only what this frame posts.
  posted = [];
  const win = el.contentWindow as unknown as Frame["win"];
  beforeRun?.(win);
  win.eval(code);
  if (widget) win.__portyxWidget = widget(win[WIDGET_KIT_GLOBAL] as Record<string, never>);
  return {
    win,
    posted,
    send: (data) => win.postMessage(data, "*"),
    html: () => win.document.getElementById("root")?.innerHTML ?? "",
  };
}

afterEach(() => {
  window.removeEventListener("message", onParent);
  for (const el of frames.splice(0)) el.remove();
});

const tick = () => new Promise((r) => setTimeout(r, 25));

const init = (extra: Record<string, unknown> = {}) => ({
  type: "init",
  id: "w",
  title: "Title",
  tokens: {},
  colorScheme: "dark",
  hidden: false,
  ...extra,
});

type Kit = {
  jsx: (type: unknown, props: unknown) => unknown;
  Stat: unknown;
  List: unknown;
  Muted: unknown;
  useFetchJson: (url: string, o?: unknown) => { data: unknown; error: string | null };
  React: { useState: (v: unknown) => [unknown, (v: unknown) => void] };
};

test("the kit is on window.__portyxKit the moment the script has run, before any init", async () => {
  const f = await frame();
  const kit = f.win[WIDGET_KIT_GLOBAL] as Record<string, unknown>;
  expect(kit).toBeDefined();
  for (const name of [
    "React",
    "jsx",
    "jsxs",
    "Fragment",
    "Stat",
    "List",
    "Button",
    "Muted",
    "useFetchJson",
    "useInterval",
    "useNow",
  ]) {
    expect(kit[name], name).toBeDefined();
  }
  expect(typeof (kit.React as Record<string, unknown>).useState).toBe("function");
  expect(f.html()).toBe("");
});

test("the guards run in the runtime, before the widget script: no WebRTC, no blocked link hints", async () => {
  window.addEventListener("message", onParent);
  const el = document.createElement("iframe");
  document.body.appendChild(el);
  frames.push(el);
  await new Promise((r) => setTimeout(r, 20));
  const win = el.contentWindow as unknown as Frame["win"];
  win.RTCPeerConnection = class {};
  win.document.head.innerHTML = '<link rel="preconnect" href="https://a.invalid/">';
  win.eval(code);
  expect(typeof win.RTCPeerConnection).toBe("undefined");
  // Removed, or (when an earlier runtime in this test DOM already cleaned the markup) blank.
  for (const link of win.document.querySelectorAll("link")) {
    expect(link.getAttribute("rel") ?? "").toBe("");
  }
  const link = win.document.createElement("link");
  link.rel = "dns-prefetch";
  expect(link.getAttribute("rel") ?? "").toBe("");
});

test("it posts ready once the document is parsed and renders nothing until init", async () => {
  const f = await frame(() => () => null);
  await tick();
  expect(f.posted.filter((m) => m.type === "ready")).toHaveLength(1);
  expect(f.html()).toBe("");
});

test("init renders the widget with { id, title }, applies the tokens and the color scheme, then reports a height", async () => {
  const f = await frame((k) => {
    const kit = k as unknown as Kit;
    return ({ id, title }: { id: string; title: string }) =>
      kit.jsx("p", { children: `hello ${id} / ${title}` });
  });
  f.send(
    init({
      tokens: { "--foreground": "rgb(1, 2, 3)", "--radius": "9px", "--evil": "x" },
      colorScheme: "light",
    }),
  );
  await tick();
  expect(f.html()).toContain("hello w / Title");
  const html = f.win.document.documentElement.style;
  expect(html.getPropertyValue("--foreground")).toBe("rgb(1, 2, 3)");
  expect(html.getPropertyValue("--radius")).toBe("9px");
  // Only the contract tokens are applied.
  expect(html.getPropertyValue("--evil")).toBe("");
  expect(html.colorScheme).toBe("light");
  // The message reaches the page window a little later, and slower on a busy machine.
  const resized = () => f.posted.some((m) => m.type === "resize" && typeof m.height === "number");
  for (let i = 0; i < 20 && !resized(); i++) await tick();
  expect(resized()).toBe(true);
});

test("a tokens message updates the theme; a second init does not render the widget again", async () => {
  let renders = 0;
  const f = await frame((k) => {
    const kit = k as unknown as Kit;
    return () => {
      renders++;
      return kit.jsx("p", { children: "x" });
    };
  });
  f.send(init({ tokens: { "--foreground": "red" } }));
  await tick();
  const first = renders;
  f.send({ type: "tokens", tokens: { "--foreground": "blue" }, colorScheme: "light" });
  f.send(init({ tokens: { "--foreground": "green" } }));
  await tick();
  const html = f.win.document.documentElement.style;
  expect(html.getPropertyValue("--foreground")).toBe("green");
  expect(renders).toBe(first);
  f.send({ type: "tokens", tokens: {}, colorScheme: "light" });
  await tick();
  expect(html.getPropertyValue("--foreground")).toBe("");
  expect(html.colorScheme).toBe("light");
});

test("messages that are not from the parent are ignored", async () => {
  const f = await frame((k) => {
    const kit = k as unknown as Kit;
    return () => kit.jsx("p", { children: "x" });
  });
  f.win.dispatchEvent(new MessageEvent("message", { data: init(), source: null }));
  f.win.dispatchEvent(new MessageEvent("message", { data: init(), source: f.win }));
  await tick();
  expect(f.html()).toBe("");
});

test("a missing widget shows a calm error card, a widget that throws shows its message", async () => {
  const none = await frame();
  none.send(init());
  await tick();
  expect(none.html()).toContain("has no default export");
  const err = console.error;
  console.error = () => {};
  try {
    const boom = await frame((k) => {
      const kit = k as unknown as Kit;
      return () => {
        throw new Error("x is not a function");
        // biome-ignore lint/correctness/noUnreachable: keeps the return type a node
        return kit.jsx("p", {});
      };
    });
    boom.send(init());
    await tick();
    expect(boom.html()).toContain("x is not a function");
    expect(boom.html()).toContain("Retry");
  } finally {
    console.error = err;
  }
});

test("the kit renders with inline styles only, and the frame gets no style element or stylesheet", async () => {
  const f = await frame((k) => {
    const kit = k as unknown as Kit;
    return () =>
      kit.jsx("div", {
        children: [
          kit.jsx(kit.Stat as never, { label: "BTC", value: "64,210", sub: "up" }),
          kit.jsx(kit.List as never, { items: [{ label: "A", value: "1" }] }),
          kit.jsx(kit.Muted as never, { children: "note" }),
        ],
      });
  });
  f.send(init());
  await tick();
  const root = f.win.document.getElementById("root") as HTMLElement;
  expect(root.textContent).toContain("64,210");
  expect(root.querySelector("[class]")).toBeNull();
  expect(root.querySelector("[style*='var(--font-display)']")).not.toBeNull();
  expect(f.win.document.querySelectorAll("style, link[rel='stylesheet']")).toHaveLength(0);
  expect(
    (f.win.document as unknown as { adoptedStyleSheets?: unknown[] }).adoptedStyleSheets ?? [],
  ).toHaveLength(0);
  // The root stacks a widget's parts like a dashboard tile body.
  expect(root.style.display).toBe("flex");
  expect(root.style.flexDirection).toBe("column");
});

test("useFetchJson in the frame posts fetch to the page and shows the answer, by request id", async () => {
  const f = await frame((k) => {
    const kit = k as unknown as Kit;
    return () => {
      const { data, error } = kit.useFetchJson("https://api.example.com/r");
      return kit.jsx("p", { children: error ?? JSON.stringify(data) });
    };
  });
  f.send(init());
  await tick();
  const request = f.posted.find((m) => m.type === "fetch");
  expect(request).toMatchObject({ type: "fetch", url: "https://api.example.com/r" });
  // An answer for another request id is ignored.
  f.send({ type: "fetch-result", reqId: 999, ok: true, status: 200, data: { n: 0 } });
  await tick();
  expect(f.html()).not.toContain('"n":0');
  f.send({ type: "fetch-result", reqId: request?.reqId, ok: true, status: 200, data: { n: 7 } });
  await tick();
  expect(f.html()).toContain('{"n":7}');
});

test("an error from the widget file while it loaded is shown instead of a vague message", async () => {
  const f = await frame();
  f.win.dispatchEvent(new ErrorEvent("error", { message: "ReferenceError: nope is not defined" }));
  f.send(init());
  await tick();
  expect(f.html()).toContain("The widget could not load: ReferenceError: nope is not defined");
});

test("a root that follows the frame height (a 100vh child) is not reported again and again", async () => {
  let observe: (() => void) | null = null;
  let frameHeight = 100;
  let restore: (() => DOMRect) | null = null;
  const f = await frame(
    (k) => {
      const kit = k as unknown as Kit;
      return () => kit.jsx("p", { children: "x" });
    },
    (win) => {
      // The test DOM has no layout: the frame is 100 high, and the root is 40 above the frame.
      Object.defineProperty(win, "innerHeight", { configurable: true, get: () => frameHeight });
      win.ResizeObserver = class {
        constructor(callback: () => void) {
          observe = callback;
        }
        observe() {}
        disconnect() {}
        unobserve() {}
      } as unknown as typeof ResizeObserver;
      // The test DOM may share this prototype with the page: it is put back at the end.
      const proto = (win.HTMLElement as unknown as typeof HTMLElement).prototype;
      restore = proto.getBoundingClientRect;
      proto.getBoundingClientRect = function (this: HTMLElement) {
        return { height: this.id === "root" ? frameHeight + 40 : 0 } as DOMRect;
      };
    },
  );
  f.send(init());
  for (let i = 0; i < 20 && !observe; i++) await tick();
  const sizes = () => f.posted.filter((m) => m.type === "resize").map((m) => m.height);
  for (let i = 0; i < 20 && sizes().length === 0; i++) await tick();
  expect(sizes()).toEqual([140]);
  // The page grows the frame to the reported height: the root follows it. No new report.
  for (let round = 0; round < 5; round++) {
    frameHeight += 40;
    f.win.dispatchEvent(new Event("resize")); // the frame was resized in this rendering frame
    (observe as (() => void) | null)?.();
  }
  await tick();
  await tick();
  if (restore) HTMLElement.prototype.getBoundingClientRect = restore;
  expect(sizes()).toEqual([140]);
});

test("equal steps of growth and shrink are all reported when the window did not resize", async () => {
  let observe: (() => void) | null = null;
  let rootHeight = 100;
  let restore: (() => DOMRect) | null = null;
  const f = await frame(
    (k) => {
      const kit = k as unknown as Kit;
      return () => kit.jsx("p", { children: "x" });
    },
    (win) => {
      // A normal widget: the frame is as tall as the last report, so the viewport moves with the root.
      Object.defineProperty(win, "innerHeight", { configurable: true, get: () => rootHeight });
      win.ResizeObserver = class {
        constructor(callback: () => void) {
          observe = callback;
        }
        observe() {}
        disconnect() {}
        unobserve() {}
      } as unknown as typeof ResizeObserver;
      const proto = (win.HTMLElement as unknown as typeof HTMLElement).prototype;
      restore = proto.getBoundingClientRect;
      proto.getBoundingClientRect = function (this: HTMLElement) {
        return { height: this.id === "root" ? rootHeight : 0 } as DOMRect;
      };
    },
  );
  f.send(init());
  for (let i = 0; i < 20 && !observe; i++) await tick();
  const sizes = () => f.posted.filter((m) => m.type === "resize").map((m) => m.height);
  for (let i = 0; i < 20 && sizes().length === 0; i++) await tick();
  for (const next of [140, 180, 220, 180, 140, 100]) {
    rootHeight = next;
    (observe as (() => void) | null)?.();
  }
  await tick();
  if (restore) HTMLElement.prototype.getBoundingClientRect = restore;
  expect(sizes()).toEqual([100, 140, 180, 220, 180, 140, 100]);
});
