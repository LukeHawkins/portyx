import { type ComponentType, lazy } from "react";

const RELOAD_KEY = "portyx.chunkReload";
/** A second chunk failure inside this window is a real fault, not a stale tab: do not loop. */
const RELOAD_WINDOW_MS = 30_000;

/**
 * Load a lazy chunk. A tab left open across an update asks for chunk files that no
 * longer exist, so the import fails and React would unmount the whole page. Reload
 * once instead, which fetches the new build. A repeat failure inside 30 s rethrows,
 * so a real fault shows the error boundary and never loops.
 */
export function importOrReload<T>(
  factory: () => Promise<T>,
  reload: () => void = () => window.location.reload(),
): Promise<T> {
  return factory().catch((error: unknown) => {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < RELOAD_WINDOW_MS) throw error;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    reload();
    // The page is going away: stay pending so React does not unmount first.
    return new Promise<T>(() => {});
  });
}

/** `React.lazy` with the reload-once recovery above. */
// biome-ignore lint/suspicious/noExplicitAny: same constraint as React.lazy
export function lazyWithReload<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
) {
  return lazy(() => importOrReload(factory));
}
