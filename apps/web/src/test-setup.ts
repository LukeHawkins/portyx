import { GlobalRegistrator } from "@happy-dom/global-registrator";

// Provides `document`, `window`, etc. so React Testing Library can render
// components under `bun test`. Loaded via `[test] preload` in bunfig.toml.
GlobalRegistrator.register();

// happy-dom has no `HTMLDialogElement.showModal()`. This minimal stand-in opens the dialog so
// `ModalDialog` can run under test. It gives no focus trap or inert page; tests that need
// those are browser checks.
if (typeof HTMLDialogElement.prototype.showModal !== "function") {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
}
