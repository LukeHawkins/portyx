import { useEffect, useState } from "react";

export interface SIIcon {
  slug: string;
  title: string;
  svg: string;
  hex: string;
}

// Module-level cache so simple-icons is loaded at most once per page lifetime.
let cache: Map<string, SIIcon> | null = null;
let loading: Promise<Map<string, SIIcon>> | null = null;

/** Lazily load all Simple Icons into a slug→icon map (cached after first call). */
export function loadSI(): Promise<Map<string, SIIcon>> {
  if (cache) return Promise.resolve(cache);
  if (!loading) {
    loading = import("simple-icons").then((mod) => {
      const map = new Map<string, SIIcon>();
      for (const val of Object.values(mod)) {
        if (val && typeof val === "object" && "slug" in val) {
          const icon = val as SIIcon;
          map.set(icon.slug, { slug: icon.slug, title: icon.title, svg: icon.svg, hex: icon.hex });
        }
      }
      cache = map;
      return cache;
    });
  }
  return loading;
}

/** Hook that returns a Simple Icons entry by slug, or null while loading/absent. */
export function useSIIcon(slug: string | null): SIIcon | null {
  const [icon, setIcon] = useState<SIIcon | null>(() =>
    slug ? (cache?.get(slug) ?? null) : null,
  );
  useEffect(() => {
    if (!slug) {
      setIcon(null);
      return;
    }
    if (cache) {
      setIcon(cache.get(slug) ?? null);
      return;
    }
    let cancelled = false;
    loadSI().then((map) => {
      if (!cancelled) setIcon(map.get(slug) ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [slug]);
  return icon;
}
