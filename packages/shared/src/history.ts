/**
 * Portyx's own search history: what the user opened or typed through portyx
 * (search bar and shortcut tiles). It is NOT browser history: portyx never reads
 * Safari data (see SPIKE-2026-10-31.md section 2). The daemon stores it in
 * `history.json` next to `config.json`.
 */

/** The one list of history kinds. Validate against this; never copy it. */
export const HISTORY_KINDS = ["shortcut", "url", "search"] as const;
export type HistoryKind = (typeof HISTORY_KINDS)[number];

export interface HistoryEntry {
  kind: HistoryKind;
  /** Shortcut id for "shortcut", the full http(s) URL for "url", the query text for "search". */
  value: string;
  /** Use times in epoch ms, oldest first, at most HISTORY_VISITS_KEPT. */
  visits: number[];
  /** Total uses, including uses whose time was dropped from `visits`. */
  count: number;
}

/** The daemon evicts the lowest-frecency entries above this size. */
export const HISTORY_MAX_ENTRIES = 500;
/** Use times kept per entry (Firefox samples the newest 10 visits). */
export const HISTORY_VISITS_KEPT = 10;
/** Longest accepted `value`, in characters. */
export const HISTORY_VALUE_MAX = 2048;
/** Frecency half-life: a use 30 days old counts half as much as a use now. */
export const HISTORY_HALF_LIFE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Frecency score (Firefox-style): the mean decayed weight of the kept visits,
 * times the total use count. 0 for an entry with no visits.
 */
export function frecency(entry: HistoryEntry, now: number): number {
  if (entry.visits.length === 0) return 0;
  let sum = 0;
  for (const t of entry.visits) sum += 2 ** (-Math.max(0, now - t) / HISTORY_HALF_LIFE_MS);
  return (sum / entry.visits.length) * entry.count;
}

/** `http://` or `https://` (any case), then at least one host character. */
const HTTP_URL = /^https?:\/\/[^\s/?#]+/i;

/**
 * The one http(s) check for history URLs, used by the daemon (input and disk) and
 * the web (before navigation). A pure string check, because this package has no
 * runtime globals (`lib: ["ESNext"]`). It rejects every other scheme (`javascript:`,
 * `data:`, `file:`), which is the security property that matters here.
 */
export function isHttpUrl(value: string): boolean {
  return HTTP_URL.test(value);
}

/** `GET /api/history`. */
export interface HistoryResponse {
  entries: HistoryEntry[];
}

/** `POST /api/history` body: record one use now. 204 on success, 400 on invalid input. */
export interface HistoryRecord {
  kind: HistoryKind;
  value: string;
}
