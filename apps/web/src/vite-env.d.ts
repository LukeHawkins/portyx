/// <reference types="vite/client" />

/**
 * Build-time env the SPA reads (Vite inlines `VITE_*` at `vite build`). The
 * SPA holds no AI token: the daemon proxies AI calls and adds it (`lib/llm.ts`).
 */
interface ImportMetaEnv {
  /** Dev daemon origin (the SPA otherwise talks to the daemon over relative `/api`). */
  readonly VITE_DAEMON_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** Package version injected at build time by vite.config.ts. */
declare const __APP_VERSION__: string;
