import { afterEach, expect, test } from "bun:test";
import { type FrameWindow, hasBlockedRel, installFrameGuards } from "@web/widgets/frame-guards";

/** Each test gets a fresh frame window, so the guards never touch the window of another test. */
const frames: HTMLIFrameElement[] = [];
afterEach(() => {
  for (const el of frames.splice(0)) el.remove();
});

async function freshWindow(): Promise<FrameWindow> {
  const el = document.createElement("iframe");
  document.body.appendChild(el);
  frames.push(el);
  await new Promise((r) => setTimeout(r, 10));
  return el.contentWindow as unknown as FrameWindow;
}

const tick = () => new Promise((r) => setTimeout(r, 15));

test("hasBlockedRel finds a blocked token in any case and in a list", () => {
  for (const rel of [
    "preconnect",
    "DNS-Prefetch",
    "prefetch",
    "preload",
    "prerender",
    "modulepreload",
    "stylesheet preload",
  ]) {
    expect(hasBlockedRel(rel), rel).toBe(true);
  }
  for (const rel of ["stylesheet", "icon", "", "canonical", 5, null]) {
    expect(hasBlockedRel(rel), String(rel)).toBe(false);
  }
});

test("the WebRTC constructors are gone, also when they were defined", async () => {
  const win = await freshWindow();
  const w = win as unknown as Record<string, unknown>;
  for (const name of [
    "RTCPeerConnection",
    "webkitRTCPeerConnection",
    "RTCDataChannel",
    "RTCIceCandidate",
  ]) {
    w[name] = class {};
  }
  installFrameGuards(win);
  for (const name of [
    "RTCPeerConnection",
    "webkitRTCPeerConnection",
    "RTCDataChannel",
    "RTCIceCandidate",
  ]) {
    expect(typeof w[name], name).toBe("undefined");
  }
});

test("history back, forward, go, pushState and replaceState are one locked no-op", async () => {
  const win = await freshWindow();
  installFrameGuards(win);
  const proto = win.History?.prototype as unknown as Record<string, () => unknown> | undefined;
  if (!proto) return; // the test DOM has no History interface: nothing to guard
  const names = ["back", "forward", "go", "pushState", "replaceState"];
  const noop = proto.back as () => unknown;
  for (const name of names) {
    expect(proto[name], name).toBe(noop);
    expect(proto[name]?.(), name).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(proto, name)?.writable, name).toBe(false);
  }
});

test("a blocked link is turned off by the rel property and by setAttribute", async () => {
  const win = await freshWindow();
  installFrameGuards(win);
  const doc = win.document;
  const a = doc.createElement("link");
  a.rel = "preconnect";
  expect(a.getAttribute("rel") ?? "").toBe("");
  const b = doc.createElement("link");
  b.setAttribute("rel", "dns-prefetch");
  expect(b.getAttribute("rel") ?? "").toBe("");
  const ok = doc.createElement("link");
  ok.rel = "icon";
  ok.setAttribute("data-x", "1");
  expect(ok.getAttribute("rel")).toBe("icon");
  // Other elements keep a `rel` they set.
  const anchor = doc.createElement("a");
  anchor.setAttribute("rel", "preload");
  expect(anchor.getAttribute("rel")).toBe("preload");
});

test("a blocked link that gets into the document another way is removed", async () => {
  const win = await freshWindow();
  installFrameGuards(win);
  const doc = win.document;
  doc.head.innerHTML =
    '<link rel="preconnect" href="https://a.invalid/"><link rel="icon" href="data:,">';
  doc.body.innerHTML = '<div><p><link rel="prefetch" href="https://b.invalid/"></p></div>';
  await tick();
  const rels = [...doc.querySelectorAll("link")].map((l) => l.getAttribute("rel"));
  expect(rels).toEqual(["icon"]);
});

test("a link that was in the document before the guards is removed", async () => {
  const win = await freshWindow();
  win.document.head.innerHTML = '<link rel="modulepreload" href="https://c.invalid/m.js">';
  installFrameGuards(win);
  expect(win.document.querySelectorAll("link")).toHaveLength(0);
});
