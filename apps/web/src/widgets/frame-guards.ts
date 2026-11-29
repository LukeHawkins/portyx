/**
 * Best-effort guards for the widget frame realm. They run INSIDE a sandboxed frame (the runtime
 * calls `installFrameGuards` before the widget script runs), never on the dashboard page.
 *
 * The frame CSP stops fetch, WebSocket, images, fonts and forms. It does not cover three things in
 * WebKit, and these guards close the plain ways in:
 *
 * - WebRTC (`RTCPeerConnection`): STUN and TURN packets can carry data to any host.
 * - `<link rel=preconnect|dns-prefetch|prefetch|...>`: a DNS lookup and a TCP connect to any host.
 *   The `rel` property, `setAttribute`, `setAttributeNS`, `Attr.value`, `relList` and markup that
 *   holds a link are cleaned before the browser acts. The observer is the last net and can be late.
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
const NAVIGATION_METHODS = ["back", "forward", "traverseTo", "navigate", "reload"] as const;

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
  // On the prototype, so `Object.getPrototypeOf(navigation).back.call(navigation)` is a no-op too.
  const navProto = (win as unknown as { Navigation?: { prototype: object } }).Navigation?.prototype;
  if (navProto) for (const name of NAVIGATION_METHODS) lock(navProto, name, noop);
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
  // A cheap check first: most added subtrees hold no link, and a tag collection needs no walk of
  // the whole subtree to say so on the next call.
  if (element.getElementsByTagName("link").length === 0) return;
  for (const link of element.querySelectorAll("link[rel]")) dropLink(link);
}

/** Turn a blocked `rel` token list into "" (the same rule the `rel` setter uses). */
function cleanRel(value: unknown): unknown {
  return hasBlockedRel(String(value)) ? "" : value;
}

const REL_ATTRIBUTE = /(\brel\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

/**
 * Blank every blocked `rel=` value in a piece of markup that holds `<link`, before the browser
 * parses it. There is no tag scan: a stray quote can end a scan before the real `rel`, so the
 * whole string is read. A `rel=` on another element is blanked too, which is harmless. A value with
 * an entity (`&`) is blanked, since an entity can spell a token.
 */
export function neutraliseLinkMarkup(html: unknown): unknown {
  if (typeof html !== "string" || html.length < 5 || !/<link/i.test(html)) return html;
  return html.replace(REL_ATTRIBUTE, (all, head: string, a?: string, b?: string, c?: string) => {
    const value = a ?? b ?? c ?? "";
    return value.includes("&") || hasBlockedRel(value) ? `${head}""` : all;
  });
}

/** Wrap a method of `proto` whose first (or `index`th) argument is markup. */
function patchMarkupMethod(proto: object | undefined, name: string, index: number): void {
  if (!proto) return;
  const original = (proto as Record<string, unknown>)[name];
  if (typeof original !== "function") return;
  (proto as Record<string, unknown>)[name] = function (this: unknown, ...args: unknown[]) {
    if (index < args.length) args[index] = neutraliseLinkMarkup(args[index]);
    return Reflect.apply(original, this, args);
  };
}

/** Wrap the setter of a property that takes markup. */
function patchMarkupSetter(proto: object | undefined, name: string): void {
  if (!proto) return;
  const descriptor = Object.getOwnPropertyDescriptor(proto, name);
  const set = descriptor?.set;
  if (!descriptor || !set) return;
  Object.defineProperty(proto, name, {
    ...descriptor,
    set(this: unknown, value: unknown) {
      set.call(this, neutraliseLinkMarkup(value));
    },
  });
}

/** The `rel` lists of links (`link.relList`), found through the getter, for the list methods. */
function blockRelList(win: FrameWindow): void {
  const probe = win.document.createElement("link");
  // The prototype that holds `relList` (`HTMLLinkElement.prototype` in a browser).
  let owner: object | null = Object.getPrototypeOf(probe);
  while (owner && !Object.getOwnPropertyDescriptor(owner, "relList")) {
    owner = Object.getPrototypeOf(owner);
  }
  const linkProto = owner;
  if (!linkProto) return;
  // The prototype of the list a link gives (`DOMTokenList.prototype` in a browser).
  const listProto = Object.getPrototypeOf(probe.relList) as DOMTokenList | null | undefined;
  if (!listProto) return;
  const relLists = new WeakSet<object>();
  const descriptor = Object.getOwnPropertyDescriptor(linkProto, "relList");
  const get = descriptor?.get;
  if (!descriptor || !get) return;
  Object.defineProperty(linkProto, "relList", {
    ...descriptor,
    get(this: HTMLLinkElement) {
      const list = get.call(this);
      relLists.add(list);
      return list;
    },
    ...(descriptor.set
      ? {
          set(this: HTMLLinkElement, value: unknown) {
            descriptor.set?.call(this, cleanRel(value));
          },
        }
      : {}),
  });
  const methods = listProto as unknown as Record<string, (...args: unknown[]) => unknown>;
  const add = methods.add;
  const toggle = methods.toggle;
  const replace = methods.replace;
  if (typeof add === "function") {
    methods.add = function (this: DOMTokenList, ...tokens: unknown[]) {
      if (!relLists.has(this)) return Reflect.apply(add, this, tokens);
      return Reflect.apply(
        add,
        this,
        tokens.filter((token) => !hasBlockedRel(String(token))),
      );
    };
  }
  if (typeof toggle === "function") {
    methods.toggle = function (this: DOMTokenList, token: unknown, force?: unknown) {
      if (relLists.has(this) && hasBlockedRel(String(token))) return false;
      return force === undefined
        ? Reflect.apply(toggle, this, [token])
        : Reflect.apply(toggle, this, [token, force]);
    };
  }
  if (typeof replace === "function") {
    methods.replace = function (this: DOMTokenList, token: unknown, next: unknown) {
      if (relLists.has(this) && hasBlockedRel(String(next))) {
        this.remove(String(token));
        return false;
      }
      return Reflect.apply(replace, this, [token, next]);
    };
  }
  const valueDescriptor = Object.getOwnPropertyDescriptor(listProto, "value");
  const valueSet = valueDescriptor?.set;
  if (valueDescriptor && valueSet) {
    Object.defineProperty(listProto, "value", {
      ...valueDescriptor,
      set(this: DOMTokenList, value: unknown) {
        valueSet.call(this, relLists.has(this) ? cleanRel(value) : value);
      },
    });
  }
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
  // `setAttributeNS` and the `value` of an `Attr` object set the same attribute.
  const setAttributeNS = elementProto?.setAttributeNS;
  if (elementProto && setAttributeNS) {
    elementProto.setAttributeNS = function (
      this: Element,
      ns: string | null,
      name: string,
      value: string,
    ) {
      const blocked =
        this.nodeName === "LINK" &&
        name.toLowerCase() === "rel" &&
        (ns === null || ns === "") &&
        hasBlockedRel(String(value));
      return setAttributeNS.call(this, ns, name, blocked ? "" : value);
    };
  }
  // `toggleAttribute("rel")` can only set an empty value, so it needs no guard.
  const attrProto = win.Attr?.prototype;
  const attrValue = attrProto && Object.getOwnPropertyDescriptor(attrProto, "value");
  if (attrProto && attrValue?.set) {
    const set = attrValue.set;
    Object.defineProperty(attrProto, "value", {
      ...attrValue,
      set(this: Attr, value: unknown) {
        const isLinkRel = this.name === "rel" && this.ownerElement?.nodeName === "LINK";
        set.call(this, isLinkRel ? cleanRel(value) : value);
      },
    });
  }
  blockRelList(win);
  // Markup that holds a link is cleaned before the browser parses it (a parsed link acts at once).
  const rangeProto = win.Range?.prototype;
  patchMarkupSetter(elementProto, "innerHTML");
  patchMarkupSetter(elementProto, "outerHTML");
  patchMarkupMethod(elementProto, "insertAdjacentHTML", 1);
  patchMarkupMethod(elementProto, "setHTMLUnsafe", 0);
  patchMarkupMethod(rangeProto, "createContextualFragment", 0);
  // The last net (a link made before the guard, or by a path not covered above): look at what is
  // added or changed, and remove it.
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
  // Hold the observer for as long as the frame window lives. Browsers keep an observing observer
  // alive anyway; some test DOMs hold it only weakly and drop it on garbage collection.
  liveObservers.set(win, observer);
  for (const link of doc.querySelectorAll("link[rel]")) dropLink(link);
}

const liveObservers = new WeakMap<object, MutationObserver>();

/** Install every guard on a frame window. Call it once, before the widget script runs. */
export function installFrameGuards(win: FrameWindow = window): void {
  removeWebRtc(win);
  blockHistory(win);
  blockLinkHints(win);
}
