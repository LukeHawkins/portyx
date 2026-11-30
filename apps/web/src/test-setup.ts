import { GlobalRegistrator } from "@happy-dom/global-registrator";

// Provides `document`, `window`, etc. so React Testing Library can render
// components under `bun test`. Loaded via `[test] preload` in bunfig.toml.
//
// External files are never fetched: a `<link rel="stylesheet">` or `<script src>` (for
// example the theme link `lib/user-theme.ts` adds) would otherwise make a real network request.
//
// An `<iframe src="/widgets/x/frame">` is the other case: happy-dom loads the frame page with its
// own fetch, from port 80 of localhost, and the refused connection shows up in a later test file.
// The interceptor refuses every request made through happy-dom, so no socket is ever opened.
// A test that mocks `globalThis.fetch` is not affected.
GlobalRegistrator.register({
  settings: {
    disableCSSFileLoading: true,
    disableJavaScriptFileLoading: true,
    fetch: {
      interceptor: {
        beforeAsyncRequest: async () => {
          throw new TypeError("no real network in tests");
        },
      },
    },
  },
});

// happy-dom has no `HTMLDialogElement.showModal()`. This minimal stand-in opens the dialog so
// `ModalDialog` can run under test. It gives no focus trap or inert page; tests that need
// those are browser checks.
if (typeof HTMLDialogElement.prototype.showModal !== "function") {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
}

// The build injects the version through Vite `define`. Tests have no bundler.
(globalThis as { __APP_VERSION__?: string }).__APP_VERSION__ ??= "test";
