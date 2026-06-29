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

/** A leading URL scheme like `http://`, `https://`, `ftp://`. */
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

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

  if (SCHEME.test(input)) return { kind: "url", url: input };
  if (looksLikeUrl(input)) return { kind: "url", url: `https://${input}` };

  return {
    kind: "query",
    url: `https://www.google.com/search?q=${encodeURIComponent(input)}`,
  };
}
