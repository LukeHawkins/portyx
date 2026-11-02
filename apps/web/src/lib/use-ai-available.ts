import { useQuery } from "@tanstack/react-query";
import { fetchAiStatus } from "@web/lib/api";
import { useEffect } from "react";

let override: boolean | null = null;
/** Last answer the status query gave, for code outside React. False until it loads. */
let lastKnown = false;

/** Tests only: force the answer (`null` restores the real check). */
export function setAiAvailableOverride(value: boolean | null): void {
  override = value;
}

/** The same answer as `useAiAvailable`, for code outside React (the UI store). */
export function aiAvailableNow(): boolean {
  return override ?? lastKnown;
}

/**
 * Is an AI backend available? The ONE place that decides. It follows `GET /api/ai/status`
 * (`available`) through the `["ai-status"]` query, and is false until the status loads.
 * Saving or removing the token invalidates that query, so the tools appear or disappear at once.
 * Callers must not test the token themselves: ask this hook (or `aiAvailableNow` outside React).
 * Tools that need AI (`requires: "ai"` in `lib/utilities.ts`) are hidden while this is false.
 */
export function useAiAvailable(): boolean {
  const status = useQuery({
    queryKey: ["ai-status"],
    queryFn: fetchAiStatus,
    enabled: override === null,
  });
  const available = status.data?.available;
  // Written after commit, never during render: a render that React discards must not leak.
  useEffect(() => {
    if (available !== undefined) lastKnown = available;
  }, [available]);
  return override ?? available ?? false;
}
