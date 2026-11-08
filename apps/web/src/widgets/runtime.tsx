import {
  WIDGET_EXPORT_GLOBAL,
  WIDGET_KIT_GLOBAL,
  WIDGET_TOKENS,
  type WidgetHostMessage,
} from "@shared/widgets";
import type { ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { onHostMessage, sendToHost } from "./frame-bridge";
import { installFrameGuards } from "./frame-guards";
import { FrameBoundary, FrameProblem, widgetKit } from "./kit";

/**
 * The widget runtime: ONE classic script that a sandboxed widget frame loads (the daemon serves it
 * once, cached). It holds a small React-compatible library (the web build maps "react" to
 * preact/compat), the kit over the bridge and this bootstrap. Build: `vite.widget-runtime.ts`.
 *
 * Order in a frame: this script runs (it sets `window.__portyxKit` at once, because the compiled
 * widget script reads it when it runs), then the widget script sets `window.__portyxWidget`. When
 * the document is parsed the runtime posts `ready`. The page answers `init` (id, title, theme
 * tokens, color scheme, visibility); the runtime applies the tokens, renders the widget into the
 * root and reports its content height whenever it changes.
 */

type Init = Extract<WidgetHostMessage, { type: "init" }>;

// Before any widget code runs (it loads after this script): best-effort guards, see frame-guards.ts.
installFrameGuards();

const win = window as unknown as Record<string, unknown>;
win[WIDGET_KIT_GLOBAL] = widgetKit;

/** A script error from the widget file while it loaded, shown instead of a vague "no export". */
let loadError: string | null = null;
window.addEventListener("error", (event) => {
  loadError ??= event.message || "unknown error";
});

/** Set the theme tokens as CSS variables on `<html>`, and the color scheme. */
function applyTokens(tokens: Record<string, string>, scheme: string): void {
  const style = document.documentElement.style;
  for (const name of WIDGET_TOKENS) {
    const value = typeof tokens === "object" && tokens !== null ? tokens[name] : undefined;
    if (typeof value === "string" && value.length > 0 && value.length <= 1000) {
      style.setProperty(name, value);
    } else style.removeProperty(name);
  }
  style.colorScheme = scheme === "light" ? "light" : "dark";
}

/** The element the widget renders into: `#root`, or one this script adds. */
function rootElement(): HTMLElement {
  const existing = document.getElementById("root");
  if (existing) return existing;
  const el = document.createElement("div");
  el.id = "root";
  document.body.appendChild(el);
  return el;
}

/** Page-like body, and a root that stacks the widget's parts the way a dashboard tile body does. */
function styleDocument(root: HTMLElement): void {
  const html = document.documentElement.style;
  html.background = "transparent";
  const body = document.body.style;
  body.margin = "0";
  body.background = "transparent";
  body.fontFamily = "var(--font-sans)";
  body.color = "var(--foreground)";
  body.fontSize = "16px";
  body.lineHeight = "1.5";
  body.setProperty("-webkit-font-smoothing", "antialiased");
  const rootStyle = root.style;
  rootStyle.display = "flex";
  rootStyle.flexDirection = "column";
  rootStyle.gap = "0.75rem";
  rootStyle.minWidth = "0";
}

/**
 * Report the content height of the root now and whenever it changes.
 *
 * A root with a child of `100vh` is as tall as the frame, so its height follows the height the page
 * gave the frame, which follows the height reported here: a loop that would end at the page cap. A
 * change of the root that matches a change of the frame height, when the window fired `resize` in
 * the same rendering frame, is that loop, not new content, so it is not reported. Without a window
 * `resize`, every change is new content (rows added one by one in a normal widget). The flag is
 * cleared two animation frames later: the observer of the same frame runs after the first one.
 */
function watchHeight(root: HTMLElement): void {
  let last = -1;
  let seen = -1;
  let seenView = -1;
  let resized = false;
  window.addEventListener("resize", () => {
    if (resized) return;
    resized = true;
    requestAnimationFrame(() => requestAnimationFrame(() => (resized = false)));
  });
  const report = () => {
    const height = Math.ceil(root.getBoundingClientRect().height);
    const view = window.innerHeight;
    const followsFrame =
      resized && seen >= 0 && view !== seenView && Math.abs(height - seen - (view - seenView)) <= 1;
    seen = height;
    seenView = view;
    if (followsFrame || height === last) return;
    last = height;
    sendToHost({ type: "resize", height });
  };
  new ResizeObserver(report).observe(root);
  report();
}

let started = false;

function start(message: Init): void {
  const root = rootElement();
  styleDocument(root);
  const widget = win[WIDGET_EXPORT_GLOBAL];
  const usable = typeof widget === "function" || (typeof widget === "object" && widget !== null);
  const Tile = widget as ComponentType<{ id: string; title: string }>;
  createRoot(root).render(
    usable ? (
      <FrameBoundary>
        <Tile id={message.id} title={message.title} />
      </FrameBoundary>
    ) : (
      <FrameProblem
        message={
          loadError
            ? `The widget could not load: ${loadError}`
            : "The widget has no default export. Export a component from tile.tsx."
        }
      />
    ),
  );
  watchHeight(root);
}

onHostMessage((message) => {
  if (message.type !== "init" && message.type !== "tokens") return;
  applyTokens(message.tokens, message.colorScheme);
  if (message.type === "init" && !started) {
    started = true;
    start(message);
  }
});

const ready = () => sendToHost({ type: "ready" });
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", ready, { once: true });
} else ready();
