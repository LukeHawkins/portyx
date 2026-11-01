/**
 * AI backend contract. The browser never holds the AI token: the daemon keeps it
 * (in `<config dir>/ai-token`, mode 0600, or env `PORTYX_AI_TOKEN`) and proxies
 * OpenAI-compatible calls from `AI_PROXY_PREFIX` to `settings.gateway.baseUrl`,
 * adding the `Authorization` header itself. The token is never exported, never
 * backed up, and never sent back to the browser.
 */

/** The browser calls `${AI_PROXY_PREFIX}/chat/completions` (same origin). */
export const AI_PROXY_PREFIX = "/api/ai/v1";

/** `GET /api/ai/status`. */
export interface AiStatus {
  /** True when a token is stored: the AI tools are shown and usable. */
  available: boolean;
  /** True when a token is stored (file or env). The token itself is never returned. */
  tokenSet: boolean;
  /** The upstream base URL the daemon proxies to (`settings.gateway.baseUrl`). */
  baseUrl: string;
}

/** `PUT /api/ai/token` body. `null` removes the stored token. 204 on success. */
export interface AiTokenUpdate {
  token: string | null;
}
