import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { WIDGET_TOKENS, type WidgetHostMessage, type WidgetInfo } from "@shared";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { WidgetTile } from "@web/widgets/widget-tile";
import type { ReactElement } from "react";

afterEach(cleanup);

function info(id: string, rest: Partial<WidgetInfo> = {}): WidgetInfo {
  return {
    id,
    manifest: { title: `Title ${id}` },
    enabled: true,
    frameUrl: `/widgets/${id}/frame?v=1`,
    error: null,
    ...rest,
  };
}

/** What the page posted into one frame, in order. */
type Sent = WidgetHostMessage[];

/** Spy on what the page posts into a frame. */
function watch(frame: HTMLIFrameElement): Sent {
  const sent: Sent = [];
  spyOn(frame.contentWindow as Window, "postMessage").mockImplementation(((
    m: WidgetHostMessage,
  ) => {
    sent.push(m);
  }) as never);
  return sent;
}

/** Deliver one message to the page as if the frame posted it (the opaque origin is "null"). */
function fromFrame(frame: HTMLIFrameElement, data: unknown, origin = "null") {
  window.dispatchEvent(
    new MessageEvent("message", { data, origin, source: frame.contentWindow as Window }),
  );
}

const frameOf = (id: string) => screen.getByTitle(`Title ${id}`) as HTMLIFrameElement;

/** Let the page's async work (a fetch and its answer) finish. */
const settle = () => act(async () => await new Promise((r) => setTimeout(r, 15)));

/** Settle until `check` holds (at most 2 s), so a slow, loaded runner does not fail a fixed wait. */
async function until(check: () => boolean, ms = 2000) {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await settle();
}

const realSetTimeout = globalThis.setTimeout;

/**
 * Render, then let each frame's own first load pass, so a test sees only what it causes. happy-dom
 * loads a frame in its own time, and a slow runner takes longer than a fixed wait. A frame that
 * finishes in the middle of a test would add an `init` to what it watches. So wait for the end of
 * the first load itself, not for a fixed time. Here that end is the `error` event: `test-setup.ts`
 * refuses every fetch, so the frame document never loads. `load` is handled too. After 5 s the
 * mount fails. If `disableIframePageLoading` is turned on, happy-dom fires `error` at once, before
 * these listeners exist, and every mount fails after 5 s: change this wait then.
 */
async function mount(ui: ReactElement) {
  const view = render(ui);
  const loads = [...view.container.querySelectorAll("iframe")].map(
    (frame) =>
      new Promise<void>((resolve, reject) => {
        const stop = realSetTimeout(() => reject(new Error("frame did not load")), 5000);
        const done = () => {
          clearTimeout(stop);
          resolve();
        };
        frame.addEventListener("load", done, { once: true });
        frame.addEventListener("error", done, { once: true });
      }),
  );
  await act(async () => {
    await Promise.all(loads);
  });
  await settle();
  return view;
}

const origFetch = globalThis.fetch;
const origOpen = window.open;
let fetched: { url: string; signal: AbortSignal | undefined }[] = [];
let answer: () => Response | Promise<Response> = () => new Response(JSON.stringify({ n: 7 }));
let opened: unknown[][] = [];

beforeEach(() => {
  fetched = [];
  answer = () => new Response(JSON.stringify({ n: 7 }));
  globalThis.fetch = ((url: string, init?: RequestInit) => {
    fetched.push({ url: String(url), signal: init?.signal ?? undefined });
    return Promise.resolve(answer());
  }) as unknown as typeof fetch;
  opened = [];
  window.open = ((...args: unknown[]) => {
    opened.push(args);
    return null;
  }) as typeof window.open;
});

const nav = navigator as unknown as { userActivation?: { isActive: boolean } };

/** A click inside a frame: the browser reports an active user activation and the frame has focus. */
function clickInside(frame: HTMLIFrameElement) {
  nav.userActivation = { isActive: true };
  Object.defineProperty(document, "activeElement", { configurable: true, get: () => frame });
}
const endActivation = () => {
  nav.userActivation = { isActive: false };
};

afterEach(() => {
  globalThis.fetch = origFetch;
  window.open = origOpen;
  delete nav.userActivation;
  delete (document as unknown as Record<string, unknown>).activeElement;
  document.documentElement.classList.remove("light");
  document.documentElement.removeAttribute("style");
});

// --- the tile and its frame ---------------------------------------------------

test("a widget renders in a glass tile with the manifest title, its body is a frame", () => {
  const { container } = render(<WidgetTile widget={info("btc")} slot="right" />);
  const tile = container.querySelector("section");
  expect(tile?.className).toContain("glass");
  expect(tile?.className).toContain("tile-widget");
  expect(tile?.className).toContain("tile-widget-btc");
  expect(tile?.getAttribute("data-widget-slot")).toBe("right");
  expect(screen.getByText("Title btc")).toBeTruthy();
  expect(container.querySelectorAll("iframe")).toHaveLength(1);
});

test("the frame has sandbox exactly allow-scripts, the frame url and the title, and nothing that loosens it", () => {
  render(<WidgetTile widget={info("btc")} />);
  const frame = frameOf("btc");
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
  expect([...frame.sandbox]).toEqual(["allow-scripts"]);
  expect(frame.getAttribute("src")).toBe("/widgets/btc/frame?v=1");
  expect(frame.getAttribute("title")).toBe("Title btc");
  expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
  for (const bad of ["allow", "allowfullscreen", "srcdoc", "credentialless"]) {
    expect(frame.hasAttribute(bad)).toBe(false);
  }
  expect(frame.getAttribute("sandbox")).not.toContain("allow-same-origin");
});

test("the header shows the manifest icon", () => {
  const { container } = render(
    <WidgetTile widget={info("a", { manifest: { title: "A", icon: "lucide:Cloud" } })} />,
  );
  expect(container.querySelector("[data-icon-mask]")?.getAttribute("data-icon-mask")).toContain(
    "Cloud",
  );
});

test("a replacing widget carries the replaced tile's class and fills its cell", () => {
  const { container } = render(<WidgetTile widget={info("mytodo")} replaces="localhost" />);
  const tile = container.querySelector("section");
  expect(tile?.className).toContain("tile-services");
  expect(tile?.className).toContain("tile-widget-mytodo");
  expect(tile?.getAttribute("data-widget-replaces")).toBe("localhost");
  expect(tile?.getAttribute("data-widget-slot")).toBeNull();
  // It fills the cell: no height is set from the content.
  expect(frameOf("mytodo").style.height).toBe("");
});

test("a new frameUrl loads in the same frame element without a remount of the tile", () => {
  const { rerender, container } = render(<WidgetTile widget={info("w")} />);
  const tile = container.querySelector("section");
  const frame = frameOf("w");
  rerender(<WidgetTile widget={info("w", { frameUrl: "/widgets/w/frame?v=2" })} />);
  expect(frame.getAttribute("src")).toBe("/widgets/w/frame?v=2");
  expect(container.querySelector("section")).toBe(tile);
  expect(frameOf("w")).toBe(frame);
});

test("a daemon error shows the error card with the message and renders no frame", () => {
  const { container } = render(
    <WidgetTile
      widget={info("bad", { frameUrl: null, error: "tile.tsx line 3: Unexpected token." })}
    />,
  );
  expect(screen.getByRole("alert").textContent).toContain("tile.tsx line 3: Unexpected token.");
  expect(screen.getByText("Title bad")).toBeTruthy();
  expect(container.querySelector("iframe")).toBeNull();
});

test("a widget with an error and a frame URL still shows the error, not the frame", () => {
  const { container } = render(
    <WidgetTile widget={info("e", { error: "widget.json: unknown key." })} />,
  );
  expect(screen.getByRole("alert").textContent).toContain("widget.json: unknown key.");
  expect(container.querySelector("iframe")).toBeNull();
});

test("a widget that did not compile (no frame URL, no error) says so", () => {
  render(<WidgetTile widget={info("x", { frameUrl: null })} />);
  expect(screen.getByRole("alert").textContent).toContain("did not compile");
});

test("a widget with no manifest uses its id as the title", () => {
  render(
    <WidgetTile
      widget={info("nomanifest", { manifest: null, frameUrl: null, error: "No manifest." })}
    />,
  );
  expect(screen.getByText("nomanifest")).toBeTruthy();
});

test("a frame that never posts ready shows the not-started card, and ready clears it", async () => {
  const timers: { fn: () => void; ms: number }[] = [];
  const orig = globalThis.setTimeout;
  globalThis.setTimeout = ((fn: () => void, ms?: number, ...rest: unknown[]) => {
    if (ms === 10_000 && new Error().stack?.includes("widget-frame")) {
      timers.push({ fn, ms });
      return 0 as never;
    }
    return orig(fn, ms, ...rest);
  }) as unknown as typeof setTimeout;
  try {
    await mount(<WidgetTile widget={info("slow")} />);
    // The frame may also report a load while it mounts (happy-dom does, in its own time), which
    // starts the wait again. The newest wait is the one that counts, so fire that one.
    expect(timers.length).toBeGreaterThanOrEqual(1);
    act(() => timers.at(-1)?.fn());
    expect(screen.getByRole("alert").textContent).toContain("did not start");
    watch(frameOf("slow"));
    act(() => fromFrame(frameOf("slow"), { type: "ready" }));
    expect(screen.queryByRole("alert")).toBeNull();
  } finally {
    globalThis.setTimeout = orig;
  }
});

// --- ready, init, tokens, visibility ------------------------------------------

test("ready makes the page send init with the id, the title, the theme tokens and the tab state", async () => {
  document.documentElement.style.setProperty("--background", "rgb(1, 2, 3)");
  document.documentElement.style.setProperty("--not-a-token", "red");
  await mount(<WidgetTile widget={info("btc")} />);
  const sent = watch(frameOf("btc"));
  act(() => fromFrame(frameOf("btc"), { type: "ready" }));
  expect(sent).toHaveLength(1);
  const init = sent[0] as Extract<WidgetHostMessage, { type: "init" }>;
  expect(init.type).toBe("init");
  expect(init.id).toBe("btc");
  expect(init.title).toBe("Title btc");
  expect(init.colorScheme).toBe("dark");
  expect(init.hidden).toBe(false);
  expect(init.tokens["--background"]).toBe("rgb(1, 2, 3)");
  expect(
    Object.keys(init.tokens).every((k) => (WIDGET_TOKENS as readonly string[]).includes(k)),
  ).toBe(true);
  expect(init.tokens["--not-a-token"]).toBeUndefined();
});

test("a theme change pushes tokens and the color scheme to every frame, once, and only when they changed", async () => {
  await mount(
    <>
      <WidgetTile widget={info("a")} />
      <WidgetTile widget={info("b")} />
    </>,
  );
  const a = watch(frameOf("a"));
  const b = watch(frameOf("b"));
  await settle();
  expect(a).toHaveLength(0);
  // A GC must not end the observer. happy-dom 20.10.6 lost it on a GC (a random failure); 20.14.6 fixed it.
  Bun.gc(true);
  document.documentElement.style.setProperty("--foreground", "rgb(9, 9, 9)");
  document.documentElement.classList.add("light");
  await until(() => a.length > 0 && b.length > 0);
  await settle();
  for (const sent of [a, b]) {
    expect(sent).toHaveLength(1);
    const tokens = sent[0] as Extract<WidgetHostMessage, { type: "tokens" }>;
    expect(tokens.type).toBe("tokens");
    expect(tokens.colorScheme).toBe("light");
    expect(tokens.tokens["--foreground"]).toBe("rgb(9, 9, 9)");
  }
  // A change that does not touch a token sends nothing.
  document.documentElement.style.setProperty("--space-page", "2rem");
  await settle();
  expect(a).toHaveLength(1);
});

test("visibilitychange pushes the tab state to each frame", async () => {
  await mount(<WidgetTile widget={info("a")} />);
  const sent = watch(frameOf("a"));
  Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
  try {
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
  } finally {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  }
  expect(sent).toEqual([{ type: "visibility", hidden: true }]);
});

// --- source and origin checks -------------------------------------------------

test("a message from any other window is ignored: no init, no fetch, no resize, no open", async () => {
  await mount(
    <>
      <WidgetTile widget={info("a")} />
      <WidgetTile widget={info("b")} />
    </>,
  );
  const sent = watch(frameOf("a"));
  const outsider = document.createElement("iframe");
  document.body.appendChild(outsider);
  const messages = [
    { type: "ready" },
    { type: "fetch", reqId: 1, url: "https://api.example.com/x" },
    { type: "resize", height: 400 },
    { type: "open", url: "https://example.com" },
  ];
  for (const data of messages) {
    // The page window itself, an unregistered frame, and no source at all.
    for (const source of [window, outsider.contentWindow, null]) {
      window.dispatchEvent(new MessageEvent("message", { data, origin: "null", source }));
    }
  }
  await settle();
  expect(sent).toEqual([]);
  expect(fetched).toEqual([]);
  expect(opened).toEqual([]);
  expect(frameOf("a").style.height).toBe("48px");
  outsider.remove();
});

test("a message whose origin is not null is ignored, even from the frame window", async () => {
  await mount(<WidgetTile widget={info("a")} />);
  const sent = watch(frameOf("a"));
  fromFrame(frameOf("a"), { type: "ready" }, "https://evil.example");
  fromFrame(frameOf("a"), { type: "fetch", reqId: 1, url: "https://api.example.com/x" }, "");
  await settle();
  expect(sent).toEqual([]);
  expect(fetched).toEqual([]);
});

test("malformed messages from the frame are ignored", async () => {
  await mount(<WidgetTile widget={info("a")} />);
  const sent = watch(frameOf("a"));
  for (const data of [
    null,
    "ready",
    42,
    {},
    { type: "unknown" },
    { type: "fetch", reqId: "1", url: "https://api.example.com/x" },
    { type: "fetch", reqId: 1.5, url: "https://api.example.com/x" },
    { type: "fetch", reqId: 1, url: 5 },
    { type: "fetch", reqId: 1, url: `https://api.example.com/${"x".repeat(3000)}` },
    { type: "resize", height: "400" },
    { type: "resize", height: Number.NaN },
    { type: "resize", height: Number.POSITIVE_INFINITY },
  ]) {
    fromFrame(frameOf("a"), data);
  }
  await settle();
  expect(sent).toEqual([]);
  expect(fetched).toEqual([]);
  expect(frameOf("a").style.height).toBe("48px");
});

// --- fetch through the bridge -------------------------------------------------

test("fetch is answered by the page through the widget proxy, and the result goes back to that frame", async () => {
  await mount(<WidgetTile widget={info("rates")} />);
  const sent = watch(frameOf("rates"));
  fromFrame(frameOf("rates"), {
    type: "fetch",
    reqId: 41,
    url: "https://api.example.com/r?a=1&b=2",
  });
  await settle();
  expect(fetched.map((f) => f.url)).toEqual([
    `/api/widgets/rates/fetch?url=${encodeURIComponent("https://api.example.com/r?a=1&b=2")}`,
  ]);
  expect(sent).toEqual([
    { type: "fetch-result", reqId: 41, ok: true, status: 200, data: { n: 7 } },
  ]);
});

test("a frame can only act for its own id: an id in the message is never used, and the answer stays in its frame", async () => {
  await mount(
    <>
      <WidgetTile widget={info("a")} />
      <WidgetTile widget={info("b")} />
    </>,
  );
  const sentA = watch(frameOf("a"));
  const sentB = watch(frameOf("b"));
  fromFrame(frameOf("a"), {
    type: "fetch",
    reqId: 1,
    url: "https://api.example.com/x",
    id: "b",
    widgetId: "b",
    widget: "b",
  });
  await settle();
  expect(fetched.map((f) => f.url)).toEqual([
    `/api/widgets/a/fetch?url=${encodeURIComponent("https://api.example.com/x")}`,
  ]);
  expect(sentA).toHaveLength(1);
  expect(sentB).toEqual([]);
  // And frame B reads as B.
  fromFrame(frameOf("b"), { type: "fetch", reqId: 1, url: "https://api.example.com/y" });
  await settle();
  expect(fetched[1]?.url).toBe(
    `/api/widgets/b/fetch?url=${encodeURIComponent("https://api.example.com/y")}`,
  );
  expect(sentB).toHaveLength(1);
  expect(sentA).toHaveLength(1);
});

test("a failed answer carries the error sentence; a rate limit also carries the wait", async () => {
  await mount(<WidgetTile widget={info("a")} />);
  const sent = watch(frameOf("a"));
  answer = () =>
    new Response(
      JSON.stringify({ error: "host evil.example is not allowed", code: "host_not_allowed" }),
      {
        status: 403,
      },
    );
  fromFrame(frameOf("a"), { type: "fetch", reqId: 1, url: "https://evil.example/x" });
  await settle();
  answer = () =>
    new Response(JSON.stringify({ error: "too often", code: "rate_limited" }), {
      status: 429,
      headers: { "retry-after": "90" },
    });
  fromFrame(frameOf("a"), { type: "fetch", reqId: 2, url: "https://api.example.com/x" });
  await settle();
  // A rate limit with no header, and an upstream 429 that is not the proxy's own rate limit.
  answer = () =>
    new Response(JSON.stringify({ error: "slow", code: "rate_limited" }), { status: 429 });
  fromFrame(frameOf("a"), { type: "fetch", reqId: 3, url: "https://api.example.com/x" });
  await settle();
  answer = () =>
    new Response(JSON.stringify({ error: "upstream said 429", code: "upstream_failed" }), {
      status: 429,
      headers: { "retry-after": "5" },
    });
  fromFrame(frameOf("a"), { type: "fetch", reqId: 4, url: "https://api.example.com/x" });
  await settle();
  expect(sent).toEqual([
    {
      type: "fetch-result",
      reqId: 1,
      ok: false,
      status: 403,
      error: "host evil.example is not allowed",
    },
    { type: "fetch-result", reqId: 2, ok: false, status: 429, error: "too often", retryAfter: 90 },
    { type: "fetch-result", reqId: 3, ok: false, status: 429, error: "slow", retryAfter: 0 },
    { type: "fetch-result", reqId: 4, ok: false, status: 429, error: "upstream said 429" },
  ]);
});

test("an answer with no JSON body, bad JSON and a network failure each give a plain sentence", async () => {
  await mount(<WidgetTile widget={info("a")} />);
  const sent = watch(frameOf("a"));
  answer = () => new Response("<html>", { status: 502 });
  fromFrame(frameOf("a"), { type: "fetch", reqId: 1, url: "https://api.example.com/x" });
  await settle();
  answer = () => new Response("not json", { status: 200 });
  fromFrame(frameOf("a"), { type: "fetch", reqId: 2, url: "https://api.example.com/x" });
  await settle();
  globalThis.fetch = (() =>
    Promise.reject(new TypeError("Failed to fetch"))) as unknown as typeof fetch;
  fromFrame(frameOf("a"), { type: "fetch", reqId: 3, url: "https://api.example.com/x" });
  await settle();
  expect(sent).toEqual([
    {
      type: "fetch-result",
      reqId: 1,
      ok: false,
      status: 502,
      error: "The data could not be loaded (status 502).",
    },
    {
      type: "fetch-result",
      reqId: 2,
      ok: false,
      status: 200,
      error: "The answer was not valid JSON.",
    },
    { type: "fetch-result", reqId: 3, ok: false, status: 0, error: "Could not reach portyx." },
  ]);
});

test("a frame may have only a few requests open at once: the next is refused at once", async () => {
  await mount(<WidgetTile widget={info("a")} />);
  const sent = watch(frameOf("a"));
  answer = () => new Promise<Response>(() => {});
  for (let i = 1; i <= 9; i++) {
    fromFrame(frameOf("a"), { type: "fetch", reqId: i, url: `https://api.example.com/${i}` });
  }
  await settle();
  expect(fetched).toHaveLength(8);
  expect(sent).toEqual([
    {
      type: "fetch-result",
      reqId: 9,
      ok: false,
      status: 429,
      error: "Too many requests at once. Wait for one to finish.",
      retryAfter: 1,
    },
  ]);
});

test("removing the tile cancels its requests and drops its later messages", async () => {
  const { unmount } = await mount(<WidgetTile widget={info("a")} />);
  const frame = frameOf("a");
  const sent = watch(frame);
  answer = () => new Promise<Response>(() => {});
  fromFrame(frame, { type: "fetch", reqId: 1, url: "https://api.example.com/x" });
  await settle();
  expect(fetched[0]?.signal?.aborted).toBe(false);
  unmount();
  expect(fetched[0]?.signal?.aborted).toBe(true);
  // The old window posts again: nobody listens.
  fromFrame(frame, { type: "fetch", reqId: 2, url: "https://api.example.com/x" });
  fromFrame(frame, { type: "ready" });
  await settle();
  expect(fetched).toHaveLength(1);
  expect(sent).toEqual([]);
});

// --- resize -------------------------------------------------------------------

/** Let the next animation frame pass: resizes of one frame are applied together at its end. */
const nextFrame = () =>
  act(async () => await new Promise<void>((r) => requestAnimationFrame(() => r())));

test("resize sets the frame height of an added widget and reveals it", async () => {
  render(<WidgetTile widget={info("a")} />);
  expect(screen.getByText("Loading…")).toBeTruthy();
  expect(frameOf("a").style.height).toBe("48px");
  expect(frameOf("a").className).toContain("opacity-0");
  act(() => fromFrame(frameOf("a"), { type: "resize", height: 120.4 }));
  expect(frameOf("a").style.height).toBe("121px");
  expect(frameOf("a").className).toContain("opacity-100");
  expect(screen.queryByText("Loading…")).toBeNull();
  await nextFrame();
  act(() => fromFrame(frameOf("a"), { type: "resize", height: 64 }));
  expect(frameOf("a").style.height).toBe("64px");
});

test("resize is bounded: a frame cannot ask for a negative or a huge height", async () => {
  render(<WidgetTile widget={info("a")} />);
  act(() => fromFrame(frameOf("a"), { type: "resize", height: 10_000_000 }));
  expect(frameOf("a").style.height).toBe("20000px");
  await nextFrame();
  act(() => fromFrame(frameOf("a"), { type: "resize", height: -50 }));
  await nextFrame();
  expect(frameOf("a").style.height).toBe("0px");
});

test("a widget that replaces a tile is at least as tall as its content, up to a cap", async () => {
  render(<WidgetTile widget={info("a")} replaces="weather" />);
  act(() => fromFrame(frameOf("a"), { type: "resize", height: 213 }));
  expect(frameOf("a").style.minHeight).toBe("min(213px, 40dvh)");
  await nextFrame();
  act(() => fromFrame(frameOf("a"), { type: "resize", height: 20_000 }));
  await nextFrame();
  expect(frameOf("a").style.minHeight).toBe("min(20000px, 40dvh)");
});

test("a widget that replaces a tile ignores the reported height: it fills its cell", () => {
  render(<WidgetTile widget={info("a")} replaces="weather" />);
  act(() => fromFrame(frameOf("a"), { type: "resize", height: 300 }));
  expect(frameOf("a").style.height).toBe("");
  expect(frameOf("a").className).toContain("flex-1");
  expect(frameOf("a").className).toContain("opacity-100");
});

// --- open ---------------------------------------------------------------------

test("open opens an http or https address in a new tab with no opener and no referrer", () => {
  render(<WidgetTile widget={info("a")} />);
  clickInside(frameOf("a"));
  act(() => fromFrame(frameOf("a"), { type: "open", url: "https://example.com/a?b=1" }));
  expect(opened).toEqual([["https://example.com/a?b=1", "_blank", "noopener,noreferrer"]]);
  // The next click (the activation ended in between) opens the next link.
  endActivation();
  act(() => fromFrame(frameOf("a"), { type: "open", url: "http://example.com/" }));
  clickInside(frameOf("a"));
  act(() => fromFrame(frameOf("a"), { type: "open", url: "http://example.com/" }));
  expect(opened).toEqual([
    ["https://example.com/a?b=1", "_blank", "noopener,noreferrer"],
    ["http://example.com/", "_blank", "noopener,noreferrer"],
  ]);
});

test("open refuses javascript:, data:, file:, blob:, relative, empty and non-string addresses", () => {
  render(<WidgetTile widget={info("a")} />);
  clickInside(frameOf("a"));
  for (const url of [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    " javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "blob:https://example.com/x",
    "vbscript:x",
    "/api/config",
    "//example.com/x",
    "example.com",
    "",
    42,
    null,
    { href: "https://example.com" },
    `https://example.com/${"x".repeat(3000)}`,
  ]) {
    act(() => fromFrame(frameOf("a"), { type: "open", url }));
  }
  expect(opened).toEqual([]);
});

test("open needs a click inside this frame: user activation that is active, and the frame focused", () => {
  render(<WidgetTile widget={info("a")} />);
  const url = "https://example.com/";
  // No user activation API: refused.
  delete nav.userActivation;
  act(() => fromFrame(frameOf("a"), { type: "open", url }));
  // Activation over: refused.
  endActivation();
  act(() => fromFrame(frameOf("a"), { type: "open", url }));
  // Active, but the click was on the page or in another widget: refused.
  nav.userActivation = { isActive: true };
  act(() => fromFrame(frameOf("a"), { type: "open", url }));
  expect(opened).toEqual([]);
  clickInside(frameOf("a"));
  act(() => fromFrame(frameOf("a"), { type: "open", url }));
  expect(opened).toHaveLength(1);
});

test("the load event of the frame sends init too, so a missed ready cannot leave it blank", async () => {
  await mount(<WidgetTile widget={info("a")} />);
  const sent = watch(frameOf("a"));
  await waitFor(() => expect(frameOf("a")).toBeTruthy());
  act(() => void frameOf("a").dispatchEvent(new Event("load")));
  expect(sent.map((m) => m.type)).toEqual(["init"]);
});
