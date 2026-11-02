/**
 * Icon contract. The daemon is the icon authority: it resolves `si:<slug>` and
 * `lucide:<Name>` to SVG and serves it at `/api/icons/<set>/<name>.svg`. The browser
 * renders that URL (`<img>` for brand icons, a CSS mask for Lucide) and bundles no
 * icon catalog. `Shortcut.icon` keeps the prefixed string as the source of truth.
 */

export const ICON_SETS = ["lucide", "si"] as const;
export type IconSet = (typeof ICON_SETS)[number];

/**
 * Version of the daemon's icon catalog (`lucide-static` + `simple-icons` package versions),
 * baked into every icon URL so `Cache-Control: immutable` stays correct after a package bump.
 * Bump it together with those packages: a daemon test fails when it drifts.
 */
export const ICON_CATALOG_VERSION = "l1.66.0-s16.24.1";

/** Default and maximum page size of `GET /api/icons/search`. */
export const ICON_SEARCH_DEFAULT_LIMIT = 60;
export const ICON_SEARCH_MAX_LIMIT = 200;

export function isIconSet(value: unknown): value is IconSet {
  return value === "lucide" || value === "si";
}

/** Split a structured icon string (`"si:github"`, `"lucide:Pin"`) into set and name. */
export function parseIcon(icon: string | null | undefined): { set: IconSet; name: string } | null {
  if (!icon) return null;
  const colon = icon.indexOf(":");
  if (colon < 0) return null;
  const set = icon.slice(0, colon);
  const name = icon.slice(colon + 1);
  if (!isIconSet(set) || name === "") return null;
  return { set, name };
}

/** Same-origin, versioned URL of one icon's SVG. */
export function iconSvgUrl(set: IconSet, name: string): string {
  return `/api/icons/v/${ICON_CATALOG_VERSION}/${set}/${encodeURIComponent(name)}.svg`;
}

/** SVG URL for a structured icon string, or null when it is not a structured icon. */
export function iconUrlFromIcon(icon: string | null | undefined): string | null {
  const parsed = parseIcon(icon);
  return parsed ? iconSvgUrl(parsed.set, parsed.name) : null;
}

/** One search hit. `hex` (brand colour, no `#`) is present for `si` only. */
export interface IconSearchResult {
  set: IconSet;
  /** Lucide PascalCase name or Simple Icons slug: the part after the prefix. */
  name: string;
  title: string;
  hex?: string;
}

/** `GET /api/icons/search?set=&q=&limit=` */
export interface IconSearchResponse {
  set: IconSet;
  query: string;
  /** Matches before `limit` was applied. */
  total: number;
  results: IconSearchResult[];
}
