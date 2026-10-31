import type { HistoryRecord, HistoryResponse } from "@shared";

/** Fetch portyx's own history (what was opened or typed through portyx). */
export async function fetchHistory(): Promise<HistoryResponse> {
  const res = await fetch("/api/history");
  if (!res.ok) throw new Error(`History fetch failed: ${res.status}`);
  return (await res.json()) as HistoryResponse;
}

/** Delete all of portyx's own history. */
export async function clearHistory(): Promise<void> {
  const res = await fetch("/api/history", { method: "DELETE" });
  if (!res.ok) throw new Error(`Clear history failed: ${res.status}`);
}

/**
 * Record one use. Fire-and-forget: `keepalive` lets the request outlive a page
 * navigation, and it never throws. The promise settles when the request does, so a
 * caller that stays on the page can refresh the history query after it.
 */
export function recordHistory(record: HistoryRecord): Promise<void> {
  try {
    return fetch("/api/history", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(record),
      keepalive: true,
    }).then(
      () => undefined,
      () => undefined,
    );
  } catch {
    return Promise.resolve();
  }
}

/** Record a shortcut launch by id. */
export function recordShortcut(id: string): Promise<void> {
  return recordHistory({ kind: "shortcut", value: id });
}

/**
 * Record what the search bar sends the browser to: a typed URL (`http(s)` only, the
 * contract stores full web URLs) or a web search for `query`.
 */
export function recordTyped(resolution: { kind: "url" | "query"; url: string }, raw: string) {
  if (resolution.kind === "query") return recordHistory({ kind: "search", value: raw.trim() });
  if (/^https?:\/\//i.test(resolution.url)) {
    return recordHistory({ kind: "url", value: resolution.url });
  }
  return Promise.resolve();
}
