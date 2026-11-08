import { createHash } from "node:crypto";
import { WIDGET_EXPORT_GLOBAL, WIDGET_RUNTIME_PATH } from "@shared";
import { cspHash, inlineScript, type WidgetRuntime } from "./widget-runtime";

/**
 * Base CSS of every widget frame. The page sends the theme tokens (`--foreground` and the rest)
 * into the frame, and the runtime sets them on `:root`. The frame is transparent, so the tile
 * card of the dashboard shows through. Kit component styles are set by the runtime through the
 * CSSOM (React `style` props), which the frame CSP allows.
 */
export const WIDGET_FRAME_CSS = [
  "*,*::before,*::after{box-sizing:border-box}",
  "html,body{margin:0;padding:0;background:transparent}",
  "body{font-family:var(--font-sans,system-ui,sans-serif);font-size:14px;line-height:1.4;color:var(--foreground,CanvasText);-webkit-font-smoothing:antialiased}",
  "#root{display:block}",
  "p,ul,ol,h1,h2,h3,h4,h5,h6,figure,blockquote,dl,dd{margin:0}",
  "ul,ol{padding:0;list-style:none}",
  "h1,h2,h3,h4,h5,h6{font-size:inherit;font-weight:inherit}",
  "button,input,select,textarea{font:inherit;color:inherit}",
  "img,svg,video,canvas{display:block;max-width:100%}",
  "a{color:inherit}",
].join("\n");

/** What one frame document needs from its widget. */
export interface FrameWidget {
  id: string;
  title: string;
  /** The compiled widget (an IIFE that assigns `window.__portyxWidget`). */
  js: string;
}

/** One frame document and the CSP that allows exactly its inline blocks. */
export interface RenderedFrame {
  html: string;
  csp: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Hash of the frame template: a render of an empty widget with fixed input, so any change to the
 * markup, the base CSS, the CSP, the script escaping or the title escaping changes it. Computed once, when the module loads.
 */
export const TEMPLATE_PROBE = renderWidgetFrame(
  // A script with a closing tag and a title with every escaped character, so a change to
  // `inlineScript` or `escapeHtml` changes the hash.
  { id: "t", title: "<>&\"'", js: "</script<!--" },
  { js: "", version: "t" },
  "http://t",
);

const TEMPLATE_VERSION = createHash("sha256")
  .update(JSON.stringify(TEMPLATE_PROBE))
  .digest("hex")
  .slice(0, 8);

/**
 * The `v` of a frame URL: 16 hex characters that change when the compiled widget (`hash`), the
 * title, the runtime version or the frame template changes. The input is short, so the cost per
 * request is small. The frame document is cached for a year under this `v`, so every part of the
 * document must be in it.
 */
export function frameVersion(hash: string, title: string, runtimeVersion: string): string {
  return createHash("sha256")
    .update(TEMPLATE_VERSION)
    .update("\0")
    .update(hash)
    .update("\0")
    .update(runtimeVersion)
    .update("\0")
    .update(title)
    .digest("hex")
    .slice(0, 16);
}

/**
 * The frame document of one widget: `<!doctype html>`, a root element, the inline base CSS, the
 * runtime as an external script and the inline widget. The CSP allows only the runtime URL, the
 * inline widget (by hash), the inline CSS (by hash) and no network at all. Each hash covers the
 * exact text between the tags.
 *
 * The runtime source in the CSP is `<origin>/widgets/runtime.js` with no query: a CSP source
 * cannot carry a query, and a path without a trailing slash matches exactly that file. `origin`
 * comes from the request, because a sandboxed frame has an opaque origin, so `'self'` would not
 * match.
 */
export function renderWidgetFrame(
  widget: FrameWidget,
  runtime: WidgetRuntime,
  origin: string,
): RenderedFrame {
  const script = inlineScript(widget.js);
  const css = WIDGET_FRAME_CSS;
  const src = `${WIDGET_RUNTIME_PATH}?v=${runtime.version}`;
  const html =
    `<!doctype html>\n<html lang="en"><head><meta charset="utf-8">` +
    `<meta name="color-scheme" content="dark light">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${escapeHtml(widget.title)}</title>` +
    `<style>${css}</style></head>` +
    `<body><div id="root" data-widget-id="${escapeHtml(widget.id)}" data-widget-title="${escapeHtml(widget.title)}" data-widget-global="${WIDGET_EXPORT_GLOBAL}"></div>` +
    `<script src="${src}"></script>` +
    `<script>${script}</script></body></html>\n`;
  const csp = [
    "default-src 'none'",
    `script-src ${origin}${WIDGET_RUNTIME_PATH} ${cspHash(script)}`,
    `style-src ${cspHash(css)}`,
    "img-src data: blob:",
    "connect-src 'none'",
    "font-src 'none'",
    "frame-ancestors 'self'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  return { html, csp };
}
