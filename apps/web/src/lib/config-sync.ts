import type { AccentColor, PortyxConfig, SettingsPatch } from "@shared";
import type { QueryClient } from "@tanstack/react-query";
import { patchConfig } from "@web/lib/api";
import { ACCENT_KEY, LABELS_KEY, SWEEP_KEY, useUiStore } from "@web/store/ui";

/** Set once this browser's old `localStorage` prefs have moved into `config.json`. */
export const PREFS_MIGRATED_KEY = "portyx.prefsMigrated";

/** The `localStorage` prefs that exist in this browser (absent keys are left out). */
export function readLocalPrefs(): SettingsPatch {
  const patch: SettingsPatch = {};
  if (typeof localStorage === "undefined") return patch;
  const labels = localStorage.getItem(LABELS_KEY);
  if (labels === "true" || labels === "false") patch.showShortcutLabels = labels === "true";
  const sweep = localStorage.getItem(SWEEP_KEY);
  if (sweep === "true" || sweep === "false") patch.showClockSweep = sweep === "true";
  const accent = localStorage.getItem(ACCENT_KEY);
  if (accent) {
    try {
      const parsed = JSON.parse(accent) as AccentColor;
      if (typeof parsed?.accent === "string" && typeof parsed.fg === "string") {
        patch.accentColor = parsed;
      }
    } catch {
      // A corrupt cache entry is ignored.
    }
  }
  return patch;
}

let migrating: Promise<MigrationResult> | null = null;
/** Set after a network failure: no more PATCH attempts until the next page load. */
let networkFailed = false;

/** Test hook: forget in-memory migration state (a page load does this in real use). */
export function resetMigrationState(): void {
  migrating = null;
  networkFailed = false;
}

type MigrationResult =
  | { kind: "saved"; config: PortyxConfig }
  | { kind: "rejected" } // the daemon answered with an error: not worth retrying
  | { kind: "network" }; // the daemon was unreachable: retry on the next page load

/**
 * One-time move of this browser's `localStorage` prefs into `config.json`. PATCHes
 * only the keys that are present. Sets the marker on success and on a daemon error
 * (HTTP), so a bad value cannot block config from applying forever. A network error
 * leaves the marker unset so the next page load retries.
 */
function migrateLocalPrefs(): Promise<MigrationResult> {
  if (migrating) return migrating;
  const patch = readLocalPrefs();
  migrating = (async (): Promise<MigrationResult> => {
    try {
      const config = await patchConfig(patch);
      localStorage.setItem(PREFS_MIGRATED_KEY, "1");
      return { kind: "saved", config };
    } catch (err) {
      // `fetch` rejects with a TypeError on a network failure; HTTP errors are plain Errors.
      if (err instanceof TypeError) {
        networkFailed = true;
        return { kind: "network" };
      }
      localStorage.setItem(PREFS_MIGRATED_KEY, "1");
      return { kind: "rejected" };
    } finally {
      migrating = null;
    }
  })();
  return migrating;
}

/**
 * Fold an incoming config (query load or SSE frame) into the UI store. On the first
 * load in a browser without the migration marker, the old local prefs win once: they
 * are saved to the config and the saved config is applied. After that, config wins.
 */
export async function syncConfigToStore(
  config: PortyxConfig,
  queryClient?: QueryClient,
): Promise<void> {
  const apply = useUiStore.getState().applySettings;
  if (typeof localStorage === "undefined" || localStorage.getItem(PREFS_MIGRATED_KEY)) {
    apply(config.settings);
    return;
  }
  // A migration is in flight (its result applies), or the daemon was unreachable:
  // keep the local values and do not send another PATCH this page load.
  if (migrating || networkFailed) return;
  if (Object.keys(readLocalPrefs()).length === 0) {
    localStorage.setItem(PREFS_MIGRATED_KEY, "1");
    apply(config.settings);
    return;
  }
  const result = await migrateLocalPrefs();
  if (result.kind === "saved") {
    queryClient?.setQueryData<PortyxConfig>(["config"], result.config);
    apply(result.config.settings);
  } else if (result.kind === "rejected") {
    apply(config.settings);
  }
}
