/**
 * Best-effort guards for the widget frame realm. They run INSIDE a sandboxed frame (the runtime
 * calls `installFrameGuards` before the widget script runs), never on the dashboard page.
 *
 * The frame CSP stops fetch, WebSocket, images, fonts and forms. It does not cover three things in
 * WebKit, and these guards close the plain ways in:
 *
 * - WebRTC (`RTCPeerConnection`): STUN and TURN packets can carry data to any host.
 * - `<link rel=preconnect|dns-prefetch|prefetch|...>`: a DNS lookup and a TCP connect to any host.
 * - `history.back()` and friends: they move the dashboard tab in its history.
 *
 * These are NOT a complete fix. A widget can get round them, for example with a child `about:blank`
 * frame, which has its own untouched globals. The docs say so. The cost is near zero: no timers, and
 * one observer that only looks at added nodes.
 */

/** A window with its globals: the frame window, or a test window. */
export type FrameWindow = Window & typeof globalThis;

/** The WebRTC names that are removed from the frame window. */
const WEBRTC_NAMES = [
  "RTCPeerConnection",
  "webkitRTCPeerConnection",
  "RTCDataChannel",
  "RTCIceCandidate",
] as const;

/** `rel` values that make the browser touch the network by themselves. */
const BLOCKED_REL = new Set([
  "preconnect",
  "dns-prefetch",
  "prefetch",
  "preload",
  "prerender",
  "modulepreload",
]);

/** The `History` methods that become no-ops. */
const HISTORY_METHODS = ["back", "forward", "go", "pushState", "replaceState"] as const;

/** The Navigation API methods that move the tab in its history, where the browser has them. */
const NAVIGATION_METHODS = ["back", "forward", "traverseTo"] as const;

/** True when a `rel` value holds a token that is blocked. */
export function hasBlockedRel(rel: unknown): boolean {
  if (typeof rel !== "string") return false;
  return rel
    .toLowerCase()
    .split(/\s+/)
    .some((token) => BLOCKED_REL.has(token));
}

/** Replace `target[name]` with `value` so widget code cannot change it back. Falls back quietly. */
function lock(target: object, name: string, value: unknown): void {
  try {
    Object.defineProperty(target, name, { value, writable: false, configurable: false });
  } catch {
    try {
      (target as Record<string, unknown>)[name] = value;
    } catch {
      // Best effort: some property is not changeable in this browser.
    }
  }
}

function removeWebRtc(win: FrameWindow): void {
  for (const name of WEBRTC_NAMES) {
    if (!(name in win)) continue;
    try {
      delete (win as unknown as Record<string, unknown>)[name];
    } catch {
      // Falls through to the lock below.
    }
    if (name in win) lock(win, name, undefined);
  }
}

function blockHistory(win: FrameWindow): void {
  const noop = () => undefined;
  const proto = win.History?.prototype;
  if (proto) for (const name of HISTORY_METHODS) lock(proto, name, noop);
  const navigation = (win as unknown as { navigation?: object }).navigation;
  if (navigation) for (const name of NAVIGATION_METHODS) lock(navigation, name, noop);
}

/** Remove a `<link>` that asks for a blocked `rel`. Returns true when it did. */
function dropLink(node: Node): boolean {
  const link = node as HTMLLinkElement;
  if (link.nodeName !== "LINK" || !hasBlockedRel(link.getAttribute("rel"))) return false;
  link.remove();
  return true;
}

/** Handle a node the observer saw: the node itself, or a link inside the added subtree. */
function scan(node: Node): void {
  if (node.nodeType !== 1) return;
  if (dropLink(node)) return;
  const element = node as Element;
  if (element.firstElementChild === null) return;
  for (const link of element.querySelectorAll("link[rel]")) dropLink(link);
}

function blockLinkHints(win: FrameWindow): void {
  const doc = win.document;
  // The paths a script uses to set a `rel`: the property and `setAttribute`. A blocked value is
  // turned into "" before the link can act on it.
  const linkProto = win.HTMLLinkElement?.prototype;
  const descriptor = linkProto && Object.getOwnPropertyDescriptor(linkProto, "rel");
  if (linkProto && descriptor?.set) {
    const set = descriptor.set;
    Object.defineProperty(linkProto, "rel", {
      ...descriptor,
      set(this: HTMLLinkElement, value: unknown) {
        set.call(this, hasBlockedRel(String(value)) ? "" : value);
      },
    });
  }
  const elementProto = win.Element?.prototype;
  const setAttribute = elementProto?.setAttribute;
  if (elementProto && setAttribute) {
    elementProto.setAttribute = function (this: Element, name: string, value: string) {
      const blocked =
        this.nodeName === "LINK" && name.toLowerCase() === "rel" && hasBlockedRel(String(value));
      return setAttribute.call(this, name, blocked ? "" : value);
    };
  }
  // Everything else (markup set with innerHTML, `relList.add`, a link made before the guard): look
  // at what is added or changed, and remove it.
  const observer = new win.MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "attributes") dropLink(record.target);
      else for (const node of record.addedNodes) scan(node);
    }
  });
  observer.observe(doc, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["rel"],
  });
  for (const link of doc.querySelectorAll("link[rel]")) dropLink(link);
}

/** Install every guard on a frame window. Call it once, before the widget script runs. */
export function installFrameGuards(win: FrameWindow = window): void {
  removeWebRtc(win);
  blockHistory(win);
  blockLinkHints(win);
}
