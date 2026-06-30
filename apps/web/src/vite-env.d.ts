/// <reference types="vite/client" />

/**
 * Build-time env the SPA reads (Vite inlines `VITE_*` at `vite build`). The
 * gateway URL/token wire the AI client to the Phase 2 LLM gateway — see
 * `lib/llm.ts`. The token in the bundle is contained to this localhost-only Mac
 * (PLAN.md Phase 9); move it server-side if the gateway is ever exposed off-LAN.
 */
interface ImportMetaEnv {
  /** OpenAI-compatible LLM gateway origin (e.g. `http://localhost:8787`). */
  readonly VITE_GATEWAY_URL?: string;
  /** Bearer token the gateway requires. */
  readonly VITE_GATEWAY_TOKEN?: string;
  /** Dev daemon origin (the SPA otherwise talks to the daemon over relative `/api`). */
  readonly VITE_DAEMON_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** Package version injected at build time by vite.config.ts. */
declare const __APP_VERSION__: string;
