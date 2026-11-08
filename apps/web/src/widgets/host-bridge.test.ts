import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import type { WidgetHostMessage } from "@shared";
import { type HostFrame, registerFrame } from "@web/widgets/host-bridge";

/**
 * The page side of the bridge, driven with a frame that is not a React tile: the rate limits and
 * the link rules. `widget-tile.test.tsx` covers the same bridge through a rendered tile.
 */

const nav = navigator as unknown as { userActivation?: { isActive: boolean } };
const origFetch = globalThis.fetch;
const origOpen = window.open;

let iframe: HTMLIFrameElement;
let sent: WidgetHostMessage[];
let resizes: number[];
let readies: number;
let opened: string[];
let proxied: number;
let now = 0;
let registered: ReturnType<typeof registerFrame>;

function register(): ReturnType<typeof registerFrame> {
  const frame: HostFrame = {
    iframe,
    id: () => "w",
    title: () => "W",
    onResize: (h) => resizes.push(h),
    onReady: () => {
      readies++;
    },
  };
  return registerFrame(frame);
}

/** Deliver one message to the page as if the frame posted it. */
function fromFrame(data: unknown) {
  window.dispatchEvent(
    new MessageEvent("message", {
      data,
      origin: "null",
      source: iframe.contentWindow as Window,
    }),
  );
}

/** A click in the frame: the browser reports an active activation and the frame has focus. */
function click() {
  nav.userActivation = { isActive: true };
  Object.defineProperty(document, "activeElement", { configurable: true, get: () => iframe });
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

beforeEach(() => {
  iframe = document.createElement("iframe");
  document.body.appendChild(iframe);
  sent = [];
  spyOn(iframe.contentWindow as Window, "postMessage").mockImplementation(((
    m: WidgetHostMessage,
  ) => {
    sent.push(m);
  }) as never);
  resizes = [];
  readies = 0;
  opened = [];
  proxied = 0;
  now = 1000;
  spyOn(performance, "now").mockImplementation(() => now);
  window.open = ((url: string) => {
    opened.push(url);
    return null;
  }) as typeof window.open;
  globalThis.fetch = (() => {
    proxied++;
    return Promise.resolve(new Response(JSON.stringify({ n: 1 })));
  }) as unknown as typeof fetch;
  registered = register();
});

afterEach(() => {
  registered.unregister();
  iframe.remove();
  window.open = origOpen;
  globalThis.fetch = origFetch;
  delete nav.userActivation;
  delete (document as unknown as Record<string, unknown>).activeElement;
  (performance.now as unknown as { mockRestore?: () => void }).mockRestore?.();
});

// --- open ---------------------------------------------------------------------

test("open: no user activation API, no open", () => {
  delete nav.userActivation;
  Object.defineProperty(document, "activeElement", { configurable: true, get: () => iframe });
  fromFrame({ type: "open", url: "https://example.com/" });
  expect(opened).toEqual([]);
});

test("open: an active activation without focus in this frame does not open", () => {
  nav.userActivation = { isActive: true };
  fromFrame({ type: "open", url: "https://example.com/" });
  expect(opened).toEqual([]);
});

test("open: one click opens one tab, however many open messages follow", () => {
  click();
  for (let i = 0; i < 50; i++) {
    now += 100;
    fromFrame({ type: "open", url: `https://example.com/${i}` });
  }
  expect(opened).toEqual(["https://example.com/0"]);
});

test("open: the next click opens again, seen when the activation ended in between", () => {
  click();
  fromFrame({ type: "open", url: "https://example.com/a" });
  nav.userActivation = { isActive: false };
  fromFrame({ type: "open", url: "https://example.com/b" });
  click();
  fromFrame({ type: "open", url: "https://example.com/c" });
  expect(opened).toEqual(["https://example.com/a", "https://example.com/c"]);
});

test("open: an activation that is still active after it should have run out is a new click", () => {
  click();
  fromFrame({ type: "open", url: "https://example.com/a" });
  now += 6000;
  fromFrame({ type: "open", url: "https://example.com/b" });
  expect(opened).toEqual(["https://example.com/a", "https://example.com/b"]);
});

test("open: each frame has its own count", () => {
  const other = document.createElement("iframe");
  document.body.appendChild(other);
  const second = registerFrame({
    iframe: other,
    id: () => "x",
    title: () => "X",
    onResize: () => {},
    onReady: () => {},
  });
  click();
  fromFrame({ type: "open", url: "https://example.com/a" });
  Object.defineProperty(document, "activeElement", { configurable: true, get: () => other });
  window.dispatchEvent(
    new MessageEvent("message", {
      data: { type: "open", url: "https://example.com/b" },
      origin: "null",
      source: other.contentWindow as Window,
    }),
  );
  expect(opened).toEqual(["https://example.com/a", "https://example.com/b"]);
  second.unregister();
  other.remove();
});

// --- ready --------------------------------------------------------------------

test("ready: the first one starts the frame, a repeat sends no new init", () => {
  fromFrame({ type: "ready" });
  expect(sent.map((m) => m.type)).toEqual(["init"]);
  expect(readies).toBe(1);
  for (let i = 0; i < 100; i++) fromFrame({ type: "ready" });
  expect(sent.map((m) => m.type)).toEqual(["init"]);
  expect(readies).toBe(1);
});

test("ready: a new document of the same frame gets its own init", () => {
  fromFrame({ type: "ready" });
  fromFrame({ type: "ready" });
  registered.newDocument();
  fromFrame({ type: "ready" });
  expect(sent.map((m) => m.type)).toEqual(["init", "init"]);
  expect(readies).toBe(2);
});

// --- resize -------------------------------------------------------------------

test("resize: the first applies at once, a flood in one frame applies the latest once", async () => {
  fromFrame({ type: "resize", height: 100 });
  expect(resizes).toEqual([100]);
  for (let h = 101; h <= 300; h++) fromFrame({ type: "resize", height: h });
  expect(resizes).toEqual([100]);
  await nextFrame();
  expect(resizes).toEqual([100, 300]);
  await nextFrame();
  await nextFrame();
  expect(resizes).toEqual([100, 300]);
});

test("resize: after a quiet frame the next one applies at once again", async () => {
  fromFrame({ type: "resize", height: 10 });
  await nextFrame();
  await nextFrame();
  fromFrame({ type: "resize", height: 20 });
  expect(resizes).toEqual([10, 20]);
});

test("resize: nothing is applied after the frame is unregistered", async () => {
  fromFrame({ type: "resize", height: 10 });
  fromFrame({ type: "resize", height: 30 });
  registered.unregister();
  await nextFrame();
  await nextFrame();
  expect(resizes).toEqual([10]);
  registered = register();
});

// --- fetch token bucket -------------------------------------------------------

const results = () =>
  sent.filter((m): m is Extract<WidgetHostMessage, { type: "fetch-result" }> => {
    return m.type === "fetch-result";
  });

/** Send one `fetch` and let its answer finish, so the cap of open requests never gets in the way. */
async function ask(reqId: number) {
  fromFrame({ type: "fetch", reqId, url: "https://example.com/" });
  await new Promise((r) => setTimeout(r, 2));
}

test("fetch: a burst over the limit gets 429 rate_limited and never reaches the proxy", async () => {
  for (let i = 1; i <= 30; i++) await ask(i);
  const limited = results().filter((m) => m.status === 429 && m.error === "rate_limited");
  expect(limited.length).toBe(20);
  expect(limited.every((m) => m.ok === false)).toBe(true);
  expect(limited.map((m) => m.reqId)).toEqual(Array.from({ length: 20 }, (_, i) => i + 11));
  expect(proxied).toBe(10);
});

test("fetch: tokens come back with time, 2 each second", async () => {
  for (let i = 1; i <= 10; i++) await ask(i);
  expect(proxied).toBe(10);
  await ask(11);
  expect(proxied).toBe(10);
  now += 1000;
  await ask(12);
  await ask(13);
  await ask(14);
  expect(proxied).toBe(12);
  expect(
    results()
      .filter((m) => m.error === "rate_limited")
      .map((m) => m.reqId),
  ).toEqual([11, 14]);
});

test("fetch: a quiet frame never reaches the limit (one request every 15 seconds)", async () => {
  for (let i = 1; i <= 10; i++) {
    now += 15_000;
    await ask(i);
  }
  expect(proxied).toBe(10);
  expect(results().some((m) => m.error === "rate_limited")).toBe(false);
});

// --- focus and ready rules ----------------------------------------------------

test("open: a second click in the same frame opens again once the page got focus back", () => {
  click();
  fromFrame({ type: "open", url: "https://example.com/a" });
  now += 2000;
  window.dispatchEvent(new Event("focus"));
  click();
  fromFrame({ type: "open", url: "https://example.com/b" });
  expect(opened).toEqual(["https://example.com/a", "https://example.com/b"]);
});

test("open: a second click works after the tab became visible again, not after it became hidden", () => {
  click();
  fromFrame({ type: "open", url: "https://example.com/a" });
  let isHidden = true;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => isHidden });
  document.dispatchEvent(new Event("visibilitychange"));
  fromFrame({ type: "open", url: "https://example.com/b" });
  expect(opened).toEqual(["https://example.com/a"]);
  isHidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  click();
  fromFrame({ type: "open", url: "https://example.com/c" });
  expect(opened).toEqual(["https://example.com/a", "https://example.com/c"]);
  delete (document as unknown as Record<string, unknown>).hidden;
});

test("a reload of the frame does not give a fresh open", () => {
  click();
  fromFrame({ type: "open", url: "https://example.com/a" });
  registered.loaded();
  fromFrame({ type: "open", url: "https://example.com/b" });
  expect(opened).toEqual(["https://example.com/a"]);
});

test("pointerdown on the page takes the focus off a focused frame", () => {
  click();
  const blur = spyOn(iframe, "blur").mockImplementation(() => undefined);
  const target = document.createElement("div");
  document.body.appendChild(target);
  target.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(blur).toHaveBeenCalledTimes(1);
  target.remove();
});

test("pointerdown on the frame itself keeps its focus, and with no focused frame nothing happens", () => {
  click();
  const blur = spyOn(iframe, "blur").mockImplementation(() => undefined);
  iframe.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(blur).not.toHaveBeenCalled();
  Object.defineProperty(document, "activeElement", {
    configurable: true,
    get: () => document.body,
  });
  document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(blur).not.toHaveBeenCalled();
});

test("a new document still starts when an old document's ready used the flag", () => {
  fromFrame({ type: "ready" });
  expect(readies).toBe(1);
  registered.newDocument();
  fromFrame({ type: "ready" }); // the old document, late
  expect(readies).toBe(2);
  registered.loaded();
  expect(sent.some((m) => m.type === "init")).toBe(true);
  fromFrame({ type: "resize", height: 90 }); // the new document, whose ready was dropped
  expect(readies).toBe(3);
  fromFrame({ type: "resize", height: 91 });
  expect(readies).toBe(3);
});
