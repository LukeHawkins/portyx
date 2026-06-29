import { GlobalRegistrator } from "@happy-dom/global-registrator";

// Provides `document`, `window`, etc. so React Testing Library can render
// components under `bun test`. Loaded via `[test] preload` in bunfig.toml.
GlobalRegistrator.register();
