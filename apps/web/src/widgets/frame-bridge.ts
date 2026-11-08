import type { WidgetFrameMessage, WidgetHostMessage } from "@shared/widgets";

/**
 * The frame side of the widget bridge. It runs INSIDE a sandboxed widget frame (the runtime
 * bundle, `runtime.tsx`), never on the dashboard page. The frame has an opaque origin, no network
 * and no access to the page: everything goes through `postMessage` to `window.parent`.
 *
 * Messages are accepted only from `window.parent`. They are sent with target origin "*": the page
 * origin is not known inside an opaque origin, and the frame CSP (`frame-ancestors 'self'`) means
 * only the dashboard page embeds a frame. Nothing sent is secret: a URL the widget asks for, its
 * content height, a link it wants opened.
 */

/** What the page answers to one `fetch` request (`fetch-result` without its type and reqId). */
export interface FetchReply {
  ok: boolean;
  status: number;
  data?: unknown;
  error?: string;
  retryAfter?: number;
}

/** Send one message to the page. */
export function sendToHost(message: WidgetFrameMessage): void {
  window.parent.postMessage(message, "*");
}

let nextRequest = 1;
const pending = new Map<number, (reply: FetchReply) => void>();
let hidden = false;
const visibilityListeners = new Set<() => void>();
let hostHandler: ((message: WidgetHostMessage) => void) | null = null;
let listening = false;

function onMessage(event: MessageEvent): void {
  if (event.source !== window.parent) return;
  const message = event.data as WidgetHostMessage | null;
  if (typeof message !== "object" || message === null) return;
  switch (message.type) {
    case "fetch-result": {
      const done = pending.get(message.reqId);
      if (!done) return;
      pending.delete(message.reqId);
      done({
        ok: message.ok === true,
        status: typeof message.status === "number" ? message.status : 0,
        data: message.data,
        error: typeof message.error === "string" ? message.error : undefined,
        retryAfter: typeof message.retryAfter === "number" ? message.retryAfter : undefined,
      });
      return;
    }
    case "visibility":
      setHidden(message.hidden === true);
      return;
    case "init":
      setHidden(message.hidden === true);
      hostHandler?.(message);
      return;
    case "tokens":
      hostHandler?.(message);
      return;
  }
}

/** Start listening to the page. Safe to call more than once. */
function listen(): void {
  if (listening) return;
  listening = true;
  window.addEventListener("message", onMessage);
}

/** Receive `init` and `tokens` messages (the runtime bootstrap). `fetch-result` and `visibility` are handled here. */
export function onHostMessage(handler: (message: WidgetHostMessage) => void): void {
  hostHandler = handler;
  listen();
}

function setHidden(next: boolean): void {
  if (next === hidden) return;
  hidden = next;
  for (const listener of [...visibilityListeners]) listener();
}

/** True while the dashboard tab is hidden (the page tells the frame). A hidden tab runs no kit timers. */
export function isHidden(): boolean {
  return hidden;
}

/** Call `listener` when the tab hides or shows. Returns the function that stops it. */
export function onVisibility(listener: () => void): () => void {
  listen();
  visibilityListeners.add(listener);
  return () => visibilityListeners.delete(listener);
}

/**
 * Ask the page to read `url` through the proxy. Resolves with the page's answer. `cancel` drops the
 * request: a late answer is ignored.
 */
export function requestFetch(url: string): { promise: Promise<FetchReply>; cancel: () => void } {
  listen();
  const reqId = nextRequest++;
  const promise = new Promise<FetchReply>((resolve) => {
    pending.set(reqId, resolve);
  });
  sendToHost({ type: "fetch", reqId, url });
  return { promise, cancel: () => void pending.delete(reqId) };
}

/** Test seam: forget every request and the hidden flag. */
export function resetFrameBridge(): void {
  pending.clear();
  visibilityListeners.clear();
  hidden = false;
  hostHandler = null;
  nextRequest = 1;
  if (listening) window.removeEventListener("message", onMessage);
  listening = false;
}
