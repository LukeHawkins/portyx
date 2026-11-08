import { WIDGET_TOKENS, type WidgetFrameMessage, type WidgetHostMessage } from "@shared/widgets";

/**
 * The page side of the widget bridge: it talks to the sandboxed frames (`widget-frame.tsx`).
 * A frame has an opaque origin and no network, so it can only ask the page for four things: data
 * through the proxy, its content height, opening a link, and "I am ready". Rules:
 *
 * - A message counts only when `event.source` is the `contentWindow` of a frame registered here
 *   (and `event.origin` is "null", the opaque origin). Anything else is ignored.
 * - The widget id comes from the registered frame, NEVER from the message. A frame can only ever
 *   act for its own id: `fetch` goes to `/api/widgets/<that id>/fetch`.
 * - Every field is checked. The page never trusts a frame.
 */

/** One registered frame. `id` and `title` are read at message time, so a rename needs no re-register. */
export interface HostFrame {
  iframe: HTMLIFrameElement;
  id: () => string;
  title: () => string;
  /** The first `resize`, and every later one, with the height in CSS pixels. */
  onResize: (height: number) => void;
  /** The frame posted `ready` (its document loaded and its runtime listens). */
  onReady: () => void;
  /** The frame element loaded a document: start the "did it start" wait again if it has not. */
  onLoadStart?: () => void;
}

/** The most `fetch` requests one frame may have open at once. */
const MAX_OPEN_REQUESTS = 8;

/** The longest address a frame may ask for. The proxy refuses long ones anyway. */
const MAX_URL_LENGTH = 2048;

/** The tallest a frame may report, in CSS pixels. */
const MAX_HEIGHT = 20_000;

/**
 * `fetch` messages: a frame may send a burst of `FETCH_BURST`, then `FETCH_PER_SECOND` more each
 * second. The kit asks for data at most every 15 seconds, so a normal widget never reaches this.
 * Over the limit the frame gets a 429 at once and the proxy is not called.
 */
const FETCH_BURST = 10;
const FETCH_PER_SECOND = 2;

/** How long a click keeps the browser's user activation, with a small margin. */
const ACTIVATION_MS = 5100;

interface Entry {
  frame: HostFrame;
  open: number;
  controller: AbortController;
  /** The frame posted `ready` for its current document: later ones are ignored. */
  ready: boolean;
  /** The `fetch` token bucket: tokens left, and when it was last topped up. */
  tokens: number;
  tokensAt: number;
  /** A link was opened and no new click has been seen since (see `openLink`). */
  opened: boolean;
  openedAt: number;
  /** Resize coalescing: the animation frame that closes the current window, and the latest height. */
  resizeFrame: number;
  resizePending: number | null;
}

const entries = new Set<Entry>();
let lastTokens = "";

/** The computed theme tokens from the page root, and its colour scheme. */
export function readTheme(): {
  tokens: Record<string, string>;
  colorScheme: "dark" | "light";
} {
  const root = document.documentElement;
  const computed = getComputedStyle(root);
  const tokens: Record<string, string> = {};
  for (const name of WIDGET_TOKENS) {
    const value = computed.getPropertyValue(name).trim();
    if (value) tokens[name] = value;
  }
  const scheme = computed.colorScheme.trim().split(/\s+/)[0];
  const colorScheme =
    scheme === "light" || (scheme !== "dark" && root.classList.contains("light"))
      ? "light"
      : "dark";
  return { tokens, colorScheme };
}

function post(entry: Entry, message: WidgetHostMessage): void {
  entry.frame.iframe.contentWindow?.postMessage(message, "*");
}

/** Send `init` to one frame: who it is, the theme and whether the tab is hidden. */
function sendInit(entry: Entry): void {
  const { tokens, colorScheme } = readTheme();
  post(entry, {
    type: "init",
    id: entry.frame.id(),
    title: entry.frame.title(),
    tokens,
    colorScheme,
    hidden: document.hidden,
  });
}

/** True for an absolute http or https address: the only address a frame may open. */
export function isWebUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > MAX_URL_LENGTH) return false;
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Open an http(s) address in a new tab, with no opener and no referrer. It opens only when all of
 * these hold:
 *
 * - the click was inside this frame: it is the focused element of the page (a click in a frame
 *   focuses it), so a click on the page or in another widget does not count;
 * - the browser reports user activation (`navigator.userActivation`) and it is active: with no
 *   such API the link is refused;
 * - this frame has not opened a link for this activation yet. One click opens one tab. The next
 *   activation is seen when the activation has ended in between, or when it is still active after
 *   it should have run out.
 */
function openLink(entry: Entry, url: unknown): void {
  if (!isWebUrl(url)) return;
  const activation = (navigator as { userActivation?: { isActive: boolean } }).userActivation;
  if (!activation) return;
  if (!activation.isActive) {
    entry.opened = false;
    return;
  }
  if (document.activeElement !== entry.frame.iframe) return;
  const now = performance.now();
  if (entry.opened && now - entry.openedAt < ACTIVATION_MS) return;
  entry.opened = true;
  entry.openedAt = now;
  window.open(url, "_blank", "noopener,noreferrer");
}

/** Take one `fetch` token. False when the frame is over its limit. */
function takeFetchToken(entry: Entry): boolean {
  const now = performance.now();
  entry.tokens = Math.min(
    FETCH_BURST,
    entry.tokens + ((now - entry.tokensAt) / 1000) * FETCH_PER_SECOND,
  );
  entry.tokensAt = now;
  if (entry.tokens < 1) return false;
  entry.tokens -= 1;
  return true;
}

/**
 * Apply a reported height at most once per animation frame. The first one applies at once, so a
 * widget shows as early as before. Later ones inside the same frame keep only the latest, which
 * applies when the frame ends. A frame that floods `resize` costs one state update per frame.
 */
function applyResize(entry: Entry, height: number): void {
  if (entry.resizeFrame !== 0) {
    entry.resizePending = height;
    return;
  }
  entry.frame.onResize(height);
  const close = () => {
    const pending = entry.resizePending;
    entry.resizePending = null;
    if (pending === null) {
      entry.resizeFrame = 0;
      return;
    }
    entry.frame.onResize(pending);
    entry.resizeFrame = requestAnimationFrame(close);
  };
  entry.resizeFrame = requestAnimationFrame(close);
}

type FetchResult = Extract<WidgetHostMessage, { type: "fetch-result" }>;

/** Read the retry wait of a `rate_limited` answer in seconds (`Retry-After`), 0 when it has none. */
function retryAfterSeconds(res: Response): number {
  const header = res.headers.get("retry-after");
  const seconds = header === null || header.trim() === "" ? Number.NaN : Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
}

/** Ask the proxy for `url` as widget `id`, and shape the answer for the frame. */
async function proxyFetch(
  id: string,
  url: string,
  signal: AbortSignal,
): Promise<Omit<FetchResult, "type" | "reqId">> {
  try {
    const res = await fetch(
      `/api/widgets/${encodeURIComponent(id)}/fetch?url=${encodeURIComponent(url)}`,
      {
        signal,
      },
    );
    if (res.ok) {
      try {
        return { ok: true, status: res.status, data: await res.json() };
      } catch {
        return { ok: false, status: res.status, error: "The answer was not valid JSON." };
      }
    }
    const body = (await res.json().catch(() => null)) as { error?: unknown; code?: unknown } | null;
    const error =
      body && typeof body.error === "string" && body.error
        ? body.error
        : `The data could not be loaded (status ${res.status}).`;
    // `retryAfter` marks a `rate_limited` answer for the kit: not a failure, so no longer backoff.
    return body?.code === "rate_limited"
      ? { ok: false, status: res.status, error, retryAfter: retryAfterSeconds(res) }
      : { ok: false, status: res.status, error };
  } catch {
    return { ok: false, status: 0, error: "Could not reach portyx." };
  }
}

async function handleFetch(entry: Entry, reqId: number, url: string): Promise<void> {
  if (!takeFetchToken(entry)) {
    post(entry, {
      type: "fetch-result",
      reqId,
      ok: false,
      status: 429,
      error: "rate_limited",
      retryAfter: 1,
    });
    return;
  }
  if (entry.open >= MAX_OPEN_REQUESTS) {
    post(entry, {
      type: "fetch-result",
      reqId,
      ok: false,
      status: 429,
      error: "Too many requests at once. Wait for one to finish.",
      retryAfter: 1,
    });
    return;
  }
  entry.open++;
  try {
    // The id is the frame's, never one from the message.
    const result = await proxyFetch(entry.frame.id(), url, entry.controller.signal);
    if (!entry.controller.signal.aborted) post(entry, { type: "fetch-result", reqId, ...result });
  } finally {
    entry.open--;
  }
}

function onMessage(event: MessageEvent): void {
  if (event.origin !== "null" || event.source === null) return;
  let entry: Entry | undefined;
  for (const candidate of entries) {
    if (candidate.frame.iframe.contentWindow === event.source) entry = candidate;
  }
  if (!entry) return;
  const message = event.data as WidgetFrameMessage | null;
  if (typeof message !== "object" || message === null) return;
  switch (message.type) {
    case "ready":
      // One `ready` per document. A new document gets its `init` from the frame `load` event.
      if (entry.ready) return;
      entry.ready = true;
      entry.frame.onReady();
      sendInit(entry);
      return;
    case "fetch":
      if (
        Number.isSafeInteger(message.reqId) &&
        typeof message.url === "string" &&
        message.url.length <= MAX_URL_LENGTH
      ) {
        void handleFetch(entry, message.reqId, message.url);
      }
      return;
    case "resize":
      // A resize comes only from a runtime that got `init` for the loaded document. If an old
      // document's `ready` used up the flag, this still marks the new document as started.
      if (!entry.ready) {
        entry.ready = true;
        entry.frame.onReady();
      }
      if (typeof message.height === "number" && Number.isFinite(message.height)) {
        applyResize(entry, Math.min(MAX_HEIGHT, Math.max(0, Math.ceil(message.height))));
      }
      return;
    case "open":
      openLink(entry, message.url);
      return;
  }
}

/** Push the theme to every frame when it changed (and only then). */
function pushTokens(): void {
  const theme = readTheme();
  const key = JSON.stringify(theme);
  if (key === lastTokens) return;
  lastTokens = key;
  for (const entry of entries) {
    post(entry, { type: "tokens", tokens: theme.tokens, colorScheme: theme.colorScheme });
  }
}

function pushVisibility(): void {
  // The user came back to the tab: a new click is possible. (WebKit sends `focus` to the focused
  // frame, not the page, so the page `focus` event is not enough.) Not reset on hidden: that would
  // let a widget open another tab while the activation lasts.
  if (!document.hidden) onPageFocus();
  for (const entry of entries) post(entry, { type: "visibility", hidden: document.hidden });
}

let observer: MutationObserver | null = null;
let queued = false;

/** One check per burst of changes: the theme link, the `light` class, an accent override. */
function queueTokens(): void {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    pushTokens();
  });
}

/** The user came back to the page: the next click in a frame is a new click. */
function onPageFocus(): void {
  for (const entry of entries) entry.opened = false;
}

/**
 * A pointer press on the page that is not on a widget frame takes the focus off a focused frame.
 * Then "the frame is the focused element" means the latest press was inside it, also when the page
 * handler stops the focus change (`preventDefault` on `mousedown`). One cheap check per press.
 */
function onPagePointerDown(event: Event): void {
  const active = document.activeElement;
  if (!(active instanceof HTMLIFrameElement)) return;
  for (const entry of entries) {
    if (entry.frame.iframe !== active) continue;
    if (event.target !== active) {
      active.blur();
      entry.opened = false;
    }
    return;
  }
}

function onStylesheetLoad(event: Event): void {
  if (event.target instanceof HTMLLinkElement) queueTokens();
}

function listen(): void {
  window.addEventListener("message", onMessage);
  document.addEventListener("visibilitychange", pushVisibility);
  document.addEventListener("load", onStylesheetLoad, true);
  window.addEventListener("focus", onPageFocus);
  document.addEventListener("pointerdown", onPagePointerDown, true);
  lastTokens = JSON.stringify(readTheme());
  observer = new MutationObserver(queueTokens);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "style"],
  });
  observer.observe(document.head, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["href", "disabled"],
  });
}

function unlisten(): void {
  window.removeEventListener("message", onMessage);
  document.removeEventListener("visibilitychange", pushVisibility);
  document.removeEventListener("load", onStylesheetLoad, true);
  window.removeEventListener("focus", onPageFocus);
  document.removeEventListener("pointerdown", onPagePointerDown, true);
  observer?.disconnect();
  observer = null;
}

/**
 * Register a frame: its messages are served from now on. Returns the function that unregisters it
 * and cancels its requests. The page listens only while a frame is registered.
 */
export function registerFrame(frame: HostFrame): {
  sendInit: () => void;
  /** The frame element fired `load`: send `init`, and let the loaded document's `ready` count. */
  loaded: () => void;
  newDocument: () => void;
  unregister: () => void;
} {
  if (entries.size === 0) listen();
  const entry: Entry = {
    frame,
    open: 0,
    controller: new AbortController(),
    ready: false,
    tokens: FETCH_BURST,
    tokensAt: performance.now(),
    opened: false,
    openedAt: 0,
    resizeFrame: 0,
    resizePending: null,
  };
  entries.add(entry);
  return {
    sendInit: () => sendInit(entry),
    loaded: () => {
      entry.ready = false;
      sendInit(entry);
      entry.frame.onLoadStart?.();
    },
    /** The frame loads a new document: its `ready` counts again. */
    newDocument: () => {
      entry.ready = false;
    },
    unregister: () => {
      entry.controller.abort();
      if (entry.resizeFrame !== 0) cancelAnimationFrame(entry.resizeFrame);
      entry.resizeFrame = 0;
      entry.resizePending = null;
      entries.delete(entry);
      if (entries.size === 0) unlisten();
    },
  };
}
