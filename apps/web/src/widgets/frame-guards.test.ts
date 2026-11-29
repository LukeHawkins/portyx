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
  // Markup is cleaned before it is parsed (the rel is blank) or the observer removes the link.
  const rels = [...doc.querySelectorAll("link")].map((l) => l.getAttribute("rel"));
  expect(rels.filter((rel) => hasBlockedRel(rel))).toEqual([]);
  expect(rels).toContain("icon");
});

test("a link that was in the document before the guards is removed", async () => {
  const win = await freshWindow();
  win.document.head.innerHTML = '<link rel="modulepreload" href="https://c.invalid/m.js">';
  installFrameGuards(win);
  // (In this test DOM an earlier install may already have cleaned the markup, so accept both.)
  const rels = [...win.document.querySelectorAll("link")].map((l) => l.getAttribute("rel"));
  expect(rels.filter((rel) => hasBlockedRel(rel))).toEqual([]);
});

test("setAttributeNS and an Attr value cannot set a blocked rel on a link", async () => {
  const win = await freshWindow();
  installFrameGuards(win);
  const doc = win.document;
  const a = doc.createElement("link");
  a.setAttributeNS(null, "rel", "preconnect");
  expect(a.getAttribute("rel") ?? "").toBe("");
  const b = doc.createElement("link");
  b.setAttribute("rel", "icon");
  const attr = b.getAttributeNode("rel");
  if (attr) attr.value = "dns-prefetch";
  expect(b.getAttribute("rel")).toBe("");
});

test("relList add, toggle, replace and value cannot add a blocked token", async () => {
  const win = await freshWindow();
  installFrameGuards(win);
  const doc = win.document;
  const link = doc.createElement("link");
  link.rel = "stylesheet";
  // (This test DOM wraps a token list in a proxy, so the list guard may not recognise it here, and
  // the `setAttribute` guard is what holds. The real WebKit check keeps the other tokens.)
  link.relList.add("preconnect", "alternate");
  expect(link.relList.contains("preconnect")).toBe(false);
  link.relList.toggle("prefetch");
  expect(link.relList.contains("prefetch")).toBe(false);
  link.relList.replace("stylesheet", "preload");
  expect(link.relList.contains("preload")).toBe(false);
  link.relList.value = "dns-prefetch";
  expect(hasBlockedRel(link.getAttribute("rel"))).toBe(false);
  // Another element's list is not touched.
  const anchor = doc.createElement("a");
  anchor.relList.add("preload");
  expect(anchor.relList.contains("preload")).toBe(true);
});

test("markup with a blocked link is cleaned before it is parsed", async () => {
  const win = await freshWindow();
  installFrameGuards(win);
  const doc = win.document;
  const rels = () => [...doc.querySelectorAll("link")].map((l) => l.getAttribute("rel"));
  doc.body.innerHTML =
    "<LINK HREF='https://a.invalid/' REL=Preconnect><link rel='icon' href='data:,'>";
  expect(rels()).toEqual(["", "icon"]);
  doc.body.innerHTML = "";
  doc.body.insertAdjacentHTML("beforeend", '<link href="a>b" rel="dns-prefetch">');
  expect(rels()).toEqual([""]);
  const fragment = doc.createRange().createContextualFragment('<link rel="stylesheet preload">');
  expect(fragment.querySelector("link")?.getAttribute("rel")).toBe("");
});

test("markup with no link is not changed", async () => {
  const { neutraliseLinkMarkup } = await import("@web/widgets/frame-guards");
  const html = '<p rel="preload">a &amp; b</p>';
  expect(neutraliseLinkMarkup(html)).toBe(html);
  expect(neutraliseLinkMarkup(5)).toBe(5);
  expect(neutraliseLinkMarkup('<link rel="&#112;reconnect">')).toBe('<link rel="">');
});

test("a stray quote in a link tag cannot hide a blocked rel", async () => {
  const { neutraliseLinkMarkup } = await import("@web/widgets/frame-guards");
  expect(neutraliseLinkMarkup("<link a' rel=preconnect href=//x>")).toBe(
    `<link a' rel="" href=//x>`,
  );
  expect(neutraliseLinkMarkup('<link href="a>b" REL=\'dns-prefetch\' x=">')).toBe(
    '<link href="a>b" REL="" x=">',
  );
  expect(neutraliseLinkMarkup('<link rel="icon" href="data:,">')).toBe(
    '<link rel="icon" href="data:,">',
  );
});

test("the Navigation prototype methods are locked as no-ops", async () => {
  const win = await freshWindow();
  const proto = (win as unknown as { Navigation?: { prototype: Record<string, unknown> } })
    .Navigation?.prototype;
  if (!proto) return; // the test DOM has no Navigation interface: nothing to guard
  installFrameGuards(win);
  for (const name of ["back", "forward", "traverseTo", "navigate", "reload"]) {
    expect((proto[name] as () => unknown)?.(), name).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(proto, name)?.writable, name).toBe(false);
  }
});

test("an added subtree with no link is not walked for links", async () => {
  const win = await freshWindow();
  installFrameGuards(win);
  const doc = win.document;
  const spy = win.Element.prototype.querySelectorAll;
  let calls = 0;
  win.Element.prototype.querySelectorAll = function (this: Element, selector: string) {
    calls++;
    return spy.call(this, selector);
  } as typeof spy;
  const wrap = doc.createElement("div");
  wrap.innerHTML = "<p><b>x</b></p>";
  doc.body.appendChild(wrap);
  await tick();
  expect(calls).toBe(0);
  const withLink = doc.createElement("div");
  withLink.appendChild(doc.createElement("p")).appendChild(doc.createElement("link")).rel = "icon";
  doc.body.appendChild(withLink);
  // The observer reports in its own time, so poll instead of one fixed wait (slow CI runners).
  for (let i = 0; i < 200 && calls === 0; i++) await tick();
  await tick();
  expect(calls).toBe(1);
  win.Element.prototype.querySelectorAll = spy;
});
