import uFuzzy from "@leeoniya/ufuzzy";
import type { HistoryEntry, HistoryKind, ShortcutView } from "@shared";
import { frecency, isHttpUrl } from "@shared";

/**
 * Search-bar logic: `resolveSearch` decides whether an entry is a URL to open or a
 * query to Google, and `rankSearch` ranks shortcuts + portyx's own history for the
 * dropdown. Pure and deterministic so it is fully tested (no DOM, no navigation).
 */

/**
 * Decide whether a search-bar entry is a URL to open or a query to Google —
 * the same call a browser's omnibox makes. Pure and deterministic so the
 * heuristic is fully tested (no DOM, no navigation here).
 */

export interface SearchResolution {
  kind: "url" | "query";
  /** Where to navigate: the URL itself, or a Google search for the query. */
  url: string;
}

/** A leading web scheme. Only `http://` and `https://` navigate: any other scheme is a search. */
const SCHEME = /^https?:\/\//i;

/** `localhost`, optionally with a `:port` and/or `/path`. */
const LOCALHOST = /^localhost(:\d+)?(\/.*)?$/i;

/**
 * Does this look like a bare host the user wants opened (`github.com`,
 * `localhost:3000`, `192.168.1.10:8080/x`) rather than something to search for?
 */
function looksLikeUrl(input: string): boolean {
  if (/\s/.test(input)) return false; // a space means it's a query ("how to …")
  if (LOCALHOST.test(input)) return true;

  const host = input.split("/")[0].split(":")[0];
  const labels = host.split(".");
  if (labels.length < 2 || labels.some((label) => label.length === 0)) return false;

  // Dotted-quad IPv4 (with or without a port/path) is a URL.
  if (labels.length === 4 && labels.every((label) => /^\d{1,3}$/.test(label))) return true;

  // Otherwise require a plausible alphabetic TLD (`com`, `dev`, `co`, …).
  return /^[a-z]{2,}$/i.test(labels[labels.length - 1]);
}

/** Resolve raw search-bar input to a navigation target. */
export function resolveSearch(raw: string): SearchResolution {
  const input = raw.trim();

  if (SCHEME.test(input) && isHttpUrl(input)) return { kind: "url", url: input };
  if (looksLikeUrl(input)) return { kind: "url", url: `https://${input}` };

  return { kind: "query", url: googleSearchUrl(input) };
}

/** The Google search URL for a query. */
export function googleSearchUrl(query: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
}

export const MAX_SHORTCUT_RESULTS = 6;
export const MAX_HISTORY_RESULTS = 4;

/** A history row in the dropdown: a URL to open or a query to search. */
export interface HistoryResult {
  kind: Exclude<HistoryKind, "shortcut">;
  value: string;
}

export interface SearchResults {
  shortcuts: ShortcutView[];
  history: HistoryResult[];
}

/** One-error typo tolerance per term (uFuzzy intraMode 1). */
const fuzzy = new uFuzzy({ intraMode: 1 });

/**
 * uFuzzy reads a leading `-` on a term as negation ("-x" lists everything without x).
 * Strip it so the term is matched literally. Returns "" when nothing is left.
 */
export function sanitizeNeedle(raw: string): string {
  return raw
    .split(/\s+/)
    .map((term) => term.replace(/^-+/, ""))
    .filter(Boolean)
    .join(" ");
}

/** Does the shortcut name literally contain the query (case-insensitive)? */
export function nameContains(shortcut: ShortcutView, query: string): boolean {
  return shortcut.name.toLowerCase().includes(query.trim().toLowerCase());
}

/** Hostname without a leading `www.`, lowercased; null when `url` does not parse. */
export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Lowercase URL without scheme, `www.` and a trailing slash, for equality checks. */
function bareUrl(url: string): string {
  return url
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/+$/, "");
}

/**
 * Rank `items` against `needle`. Order: match tier (a word of `lead` starts with the
 * needle, then a plain substring of `hay`, then any other fuzzy or typo match), then
 * frecency, then uFuzzy's own order.
 */
function rankMatches<T>(
  needle: string,
  items: T[],
  hay: (item: T) => string,
  lead: (item: T) => string,
  score: (item: T) => number,
): T[] {
  const haystack = items.map(hay);
  const [idxs, , order] = fuzzy.search(haystack, needle, 1, Number.POSITIVE_INFINITY);
  if (!idxs || idxs.length === 0) return [];
  const position = new Map<number, number>();
  for (let k = 0; k < idxs.length; k++) position.set(idxs[k], order ? order.indexOf(k) : k);
  const lowered = needle.toLowerCase();
  const tier = (i: number): number => {
    const words = lead(items[i])
      .toLowerCase()
      .split(/[\s/._-]+/);
    if (words.some((w) => w.startsWith(lowered))) return 0;
    return haystack[i].toLowerCase().includes(lowered) ? 1 : 2;
  };
  return [...idxs]
    .map((i) => ({ i, tier: tier(i), score: score(items[i]), pos: position.get(i) ?? 0 }))
    .sort((a, b) => a.tier - b.tier || b.score - a.score || a.pos - b.pos)
    .map((r) => items[r.i]);
}

/**
 * Rank the dropdown for `query`: shortcuts first (fuzzy on name, target host and
 * category, max 6), then portyx's own history (url + search entries, max 4) minus
 * URLs a shortcut already covers. An empty query returns nothing.
 */
export function rankSearch(
  query: string,
  shortcuts: ShortcutView[],
  history: HistoryEntry[],
  now: number,
): SearchResults {
  const needle = sanitizeNeedle(query);
  if (!needle) return { shortcuts: [], history: [] };

  const shortcutUse = new Map<string, HistoryEntry>();
  for (const e of history) if (e.kind === "shortcut") shortcutUse.set(e.value, e);

  const matchedShortcuts = rankMatches(
    needle,
    shortcuts,
    (s) => `${s.name} ${s.kind === "url" ? (hostOf(s.target) ?? "") : ""} ${s.category}`,
    (s) => s.name,
    (s) => {
      const use = shortcutUse.get(s.id);
      return use ? frecency(use, now) : 0;
    },
  ).slice(0, MAX_SHORTCUT_RESULTS);

  const targets = new Set<string>();
  const hosts = new Set<string>();
  for (const s of shortcuts) {
    if (s.kind !== "url") continue;
    targets.add(bareUrl(s.target));
    const host = hostOf(s.target);
    if (host) hosts.add(host);
  }
  const candidates = history.filter((e) => {
    if (e.kind === "search") return true;
    if (e.kind !== "url" || !isHttpUrl(e.value)) return false;
    if (targets.has(bareUrl(e.value))) return false;
    const host = hostOf(e.value);
    return !(host && hosts.has(host));
  });

  const matchedHistory = rankMatches(
    needle,
    candidates,
    (e) => e.value,
    (e) => (e.kind === "url" ? bareUrl(e.value) : e.value),
    (e) => frecency(e, now),
  )
    .slice(0, MAX_HISTORY_RESULTS)
    .map((e): HistoryResult => ({ kind: e.kind === "url" ? "url" : "search", value: e.value }));

  return { shortcuts: matchedShortcuts, history: matchedHistory };
}
