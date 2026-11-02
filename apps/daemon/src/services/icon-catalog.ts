import type { IconSearchResult, IconSet } from "@shared";
import lucidePkg from "lucide-static/package.json";
// @ts-expect-error: the package `exports` map hides package.json from TypeScript; Bun resolves and bundles it.
import siPkg from "simple-icons/package.json";

/** A resolved icon: SVG markup ready to serve as `image/svg+xml`. */
export interface ResolvedIcon {
  svg: string;
  /** Brand colour for `si` (no `#`); absent for Lucide, which uses `currentColor`. */
  hex?: string;
}

/** Icon data sources. Defaults are static-specifier dynamic imports, so `bun build --compile` bundles them. */
export interface IconCatalogOptions {
  /** PascalCase export name to raw SVG string (the `lucide-static` ESM barrel). */
  loadLucide?: () => Promise<Record<string, string>>;
  /** Simple Icons entries (the `simple-icons` barrel). */
  loadSi?: () => Promise<Record<string, unknown>>;
}

interface LucideEntry {
  /** PascalCase name used in config (`SkipForward`). */
  name: string;
  svg: string;
}

interface SiEntry {
  slug: string;
  title: string;
  hex: string;
  svg: string;
}

/** Match key: case and hyphens ignored, so `SkipForward`, `skip-forward` and `Table2` all hit. */
function lucideKey(name: string): string {
  return name.replace(/-/g, "").toLowerCase();
}

/** Strip the licence comment so every response is just the `<svg>`. */
function cleanLucide(svg: string): string {
  return svg.replace(/<!--[\s\S]*?-->\s*/g, "").trim();
}

/** Give the brand icon its colour so a bare `<img>` shows it, and drop the inner `<title>`. */
function colourSi(svg: string, hex: string): string {
  return svg.replace(/<title>[\s\S]*?<\/title>/, "").replace("<svg ", `<svg fill="#${hex}" `);
}

/** Version string of the installed icon packages; must equal `ICON_CATALOG_VERSION`. */
export const INSTALLED_ICON_VERSION = `l${lucidePkg.version}-s${siPkg.version}`;

/**
 * Icon authority for the dashboard: resolves `si:`/`lucide:` names to SVG and searches
 * the catalogs. Data comes from `lucide-static` and `simple-icons` through static-specifier
 * imports, so a compiled binary carries it (no `node_modules` at run time). The imports
 * are dynamic and lazy: the ~5 MB of icon data loads on the first icon request, not at boot.
 * Catalog lookups use `Map`s, so `constructor` or `__proto__` are plain misses.
 */
export class IconCatalog {
  private readonly loadLucideSource: () => Promise<Record<string, string>>;
  private readonly loadSiSource: () => Promise<Record<string, unknown>>;
  private lucide: Promise<Map<string, LucideEntry>> | null = null;
  private si: Promise<Map<string, SiEntry>> | null = null;
  private readonly svgMemo = new Map<string, ResolvedIcon>();

  constructor(options: IconCatalogOptions = {}) {
    this.loadLucideSource =
      options.loadLucide ??
      (async () => (await import("lucide-static")) as unknown as Record<string, string>);
    this.loadSiSource =
      options.loadSi ??
      (async () => (await import("simple-icons")) as unknown as Record<string, unknown>);
  }

  /** Catalog version, for ETags and the versioned URL. */
  version(): string {
    return INSTALLED_ICON_VERSION;
  }

  private loadLucide(): Promise<Map<string, LucideEntry>> {
    this.lucide ??= (async () => {
      const map = new Map<string, LucideEntry>();
      const mod = await this.loadLucideSource();
      for (const name of Object.keys(mod).sort()) {
        const svg = mod[name];
        if (typeof svg === "string" && /^[A-Z][A-Za-z0-9]*$/.test(name)) {
          map.set(lucideKey(name), { name, svg });
        }
      }
      return map;
    })();
    return this.lucide;
  }

  private loadSi(): Promise<Map<string, SiEntry>> {
    this.si ??= (async () => {
      const map = new Map<string, SiEntry>();
      const mod = await this.loadSiSource();
      for (const v of Object.values(mod)) {
        const e = v as Partial<SiEntry> | null;
        if (e && typeof e === "object" && typeof e.slug === "string" && typeof e.hex === "string") {
          map.set(e.slug, { slug: e.slug, title: String(e.title), hex: e.hex, svg: "" });
          // `svg` is a lazy getter on the entry: keep the source and read it on demand.
          this.siSource.set(e.slug, e as { svg: string });
        }
      }
      return map;
    })();
    return this.si;
  }

  private readonly siSource = new Map<string, { svg: string }>();

  /** Resolve one icon to SVG, or null for an unknown or malformed name. Never throws. */
  async resolve(set: IconSet, name: string): Promise<ResolvedIcon | null> {
    if (set === "lucide") {
      if (!/^[A-Za-z0-9-]+$/.test(name)) return null;
      const entry = (await this.loadLucide()).get(lucideKey(name));
      if (!entry) return null;
      return this.memo(`lucide:${entry.name}`, () => ({ svg: cleanLucide(entry.svg) }));
    }
    if (!/^[a-z0-9-]+$/.test(name)) return null;
    const entry = (await this.loadSi()).get(name);
    const src = this.siSource.get(name);
    if (!entry || !src) return null;
    return this.memo(`si:${entry.slug}`, () => ({
      svg: colourSi(src.svg, entry.hex),
      hex: entry.hex,
    }));
  }

  private memo(key: string, build: () => ResolvedIcon): ResolvedIcon | null {
    const hit = this.svgMemo.get(key);
    if (hit) return hit;
    try {
      const icon = build();
      this.svgMemo.set(key, icon);
      return icon;
    } catch {
      return null;
    }
  }

  /** Substring search (prefix hits first). Returns the page and the total match count. */
  async search(
    set: IconSet,
    query: string,
    limit: number,
  ): Promise<{ total: number; results: IconSearchResult[] }> {
    const q = query.trim().toLowerCase();
    const all: IconSearchResult[] =
      set === "lucide"
        ? [...(await this.loadLucide()).values()].map((e) => ({
            set,
            name: e.name,
            title: e.name,
          }))
        : [...(await this.loadSi()).values()].map((e) => ({
            set,
            name: e.slug,
            title: e.title,
            hex: e.hex,
          }));
    if (!q) return { total: all.length, results: all.slice(0, limit) };
    const prefix: IconSearchResult[] = [];
    const rest: IconSearchResult[] = [];
    const compact = q.replace(/[\s-]/g, "");
    for (const r of all) {
      const hay = [r.title.toLowerCase(), r.name.toLowerCase()];
      if (hay.some((h) => h.startsWith(q) || h.replace(/-/g, "").startsWith(compact))) {
        prefix.push(r);
      } else if (hay.some((h) => h.includes(q) || h.replace(/-/g, "").includes(compact))) {
        rest.push(r);
      }
    }
    const hits = [...prefix, ...rest];
    return { total: hits.length, results: hits.slice(0, limit) };
  }
}
