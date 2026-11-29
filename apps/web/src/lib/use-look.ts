import { HIDEABLE_TILES, type HideableTile, type LookId, lookOf } from "@shared";
import { useQuery } from "@tanstack/react-query";
import { fetchConfig } from "@web/lib/api";
import { useUiStore } from "@web/store/ui";
import { useEffect, useMemo, useState } from "react";

const KNOWN = new Set<string>(HIDEABLE_TILES);

/** Where the last saved list is kept, so the first paint of a new tab already has the right layout. */
export const HIDDEN_TILES_KEY = "portyx.hiddenTiles";

function readCache(): HideableTile[] | undefined {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(HIDDEN_TILES_KEY);
    const list: unknown = raw ? JSON.parse(raw) : undefined;
    return Array.isArray(list) ? (list as HideableTile[]) : undefined;
  } catch {
    return undefined;
  }
}

/** The built-in tiles that are switched off. A hand-edited config may hold other words: ignore them. */
export function useHiddenTiles(): ReadonlySet<HideableTile> {
  // The welcome card previews a look before it saves it.
  const preview = useUiStore((s) => s.previewHiddenTiles);
  // Select only this field: a change to any other setting does not re-render the caller.
  const { data: saved, isSuccess } = useQuery({
    queryKey: ["config"],
    queryFn: fetchConfig,
    select: (config) => config.settings.hiddenTiles,
  });
  // Until the config arrives, use the list from the last visit (the layout then does not jump).
  const [cached] = useState(readCache);
  const list = preview ?? (isSuccess ? saved : cached);
  const stored = JSON.stringify(saved ?? []);
  useEffect(() => {
    if (!isSuccess || typeof localStorage === "undefined") return;
    try {
      if (localStorage.getItem(HIDDEN_TILES_KEY) !== stored) {
        localStorage.setItem(HIDDEN_TILES_KEY, stored);
      }
    } catch {
      // Blocked storage throws: the next visit just starts without the cached layout.
    }
  }, [isSuccess, stored]);
  return useMemo(
    () => new Set((list ?? []).filter((t): t is HideableTile => KNOWN.has(t))),
    [list],
  );
}

/** The look that matches the hidden tiles: "calm", "balanced", "full" or "custom". */
export function useLook(): LookId | "custom" {
  const hidden = useHiddenTiles();
  return lookOf([...hidden]);
}
