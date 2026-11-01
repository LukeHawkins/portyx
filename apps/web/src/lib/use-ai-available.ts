import { GATEWAY_TOKEN } from "@web/lib/llm";

/** True when an AI gateway token is set. Pure, so a test can call it with any token. */
export function isAiAvailable(token: string): boolean {
  return token.trim().length > 0;
}

let override: boolean | null = null;

/** Tests only: force the answer (`null` restores the real check). */
export function setAiAvailableOverride(value: boolean | null): void {
  override = value;
}

/** The same answer as `useAiAvailable`, for code outside React (the UI store). */
export function aiAvailableNow(): boolean {
  return override ?? isAiAvailable(GATEWAY_TOKEN);
}

/**
 * Is an AI backend available? The ONE place that decides. Today it is true when the build
 * inlined a non-empty `VITE_GATEWAY_TOKEN`. Phase 16 moves this to a runtime config check.
 * Callers must not test the token themselves: ask this hook (or `aiAvailableNow` outside React).
 * Tools that need AI (`requires: "ai"` in `lib/utilities.ts`) are hidden while this is false.
 */
export function useAiAvailable(): boolean {
  return aiAvailableNow();
}
