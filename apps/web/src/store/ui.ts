import type { AccentColor, HideableTile, Settings } from "@shared";
import { aiAvailableNow } from "@web/lib/use-ai-available";
import { availableUtilities, findUtility } from "@web/lib/utilities";
import { create } from "zustand";

type Theme = "dark" | "light";

/** Where the chosen theme persists (also read by the no-flash script in index.html). */
const STORAGE_KEY = "portyx.theme";
export const LABELS_KEY = "portyx.showShortcutLabels";
export const SWEEP_KEY = "portyx.showClockSweep";
export const ACCENT_KEY = "portyx.accentColor";

function readStoredTheme(): Theme {
  try {
    if (typeof localStorage === "undefined") return "dark";
    return localStorage.getItem(STORAGE_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function persistTheme(theme: Theme): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Blocked storage throws: the theme then lasts for this page only.
  }
}

/** The settings the store mirrors from `config.json` (the source of truth). */
export type SyncedSettings = Pick<
  Settings,
  "theme" | "showShortcutLabels" | "showClockSweep" | "accentColor"
>;

interface UiState {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
  /** Accent colour override. Null = default monochrome (white/black). Source of truth: config.json; localStorage is the no-flash cache. */
  accentColor: AccentColor | null;
  setAccentColor: (v: AccentColor | null) => void;
  /** Whether the SSE channel to the daemon is currently open (offline indicator). */
  connected: boolean;
  setConnected: (connected: boolean) => void;
  /** utilityId of the currently open utility modal, or null when closed. */
  openModal: string | null;
  openModalById: (id: string) => void;
  closeModal: () => void;
  /** Whether shortcut tiles show their text label below the icon. Persists to localStorage. */
  showShortcutLabels: boolean;
  setShowShortcutLabels: (v: boolean) => void;
  /** Whether the Shortcuts rail (and Pinned tile) are in edit mode. */
  shortcutsEditing: boolean;
  setShortcutsEditing: (v: boolean) => void;
  /** Shortcut ID being dragged from the Pinned tile (cross-tile DnD into the shortcuts rail). */
  draggingPinnedId: string | null;
  setDraggingPinnedId: (id: string | null) => void;
  /** Whether the ambient clock sweep effect is shown on the centre tile. Persists to localStorage. */
  showClockSweep: boolean;
  setShowClockSweep: (v: boolean) => void;
  /** A look the welcome card is trying out. Overrides `settings.hiddenTiles` until the card closes. */
  previewHiddenTiles: HideableTile[] | null;
  setPreviewHiddenTiles: (tiles: HideableTile[] | null) => void;
  /** Fold settings from `config.json` into the store and refresh the localStorage cache. */
  applySettings: (settings: SyncedSettings) => void;
}

/**
 * Client-only UI state. Dark is the identity/default; the light toggle persists to
 * localStorage for instant no-flash on load and falls back gracefully when the daemon
 * is offline. The controls strip also PATCHes the daemon config so theme propagates
 * over SSE to every open tab; `useDaemonEvents` syncs incoming config events back here.
 * The active class is applied to <html> by `useApplyTheme`.
 */
function readStoredAccent(): AccentColor | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(ACCENT_KEY);
    return raw ? (JSON.parse(raw) as AccentColor) : null;
  } catch {
    return null;
  }
}

function cacheAccent(v: AccentColor | null): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (v) localStorage.setItem(ACCENT_KEY, JSON.stringify(v));
    else localStorage.removeItem(ACCENT_KEY);
  } catch {
    // Blocked storage throws: the accent then lasts for this page only.
  }
}

/** A saved on/off flag; on when nothing is saved or storage is blocked. */
function readBool(key: string): boolean {
  try {
    return typeof localStorage === "undefined" ? true : localStorage.getItem(key) !== "false";
  } catch {
    return true;
  }
}

function cacheBool(key: string, v: boolean): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, String(v));
  } catch {
    // Blocked storage throws: the setting then lasts for this page only.
  }
}

export const useUiStore = create<UiState>((set) => ({
  theme: readStoredTheme(),
  toggleTheme: () =>
    set((s) => {
      const theme: Theme = s.theme === "dark" ? "light" : "dark";
      persistTheme(theme);
      return { theme };
    }),
  setTheme: (theme) => {
    persistTheme(theme);
    set({ theme });
  },
  accentColor: readStoredAccent(),
  setAccentColor: (v) => {
    cacheAccent(v);
    set({ accentColor: v });
  },
  // Optimistically connected: the SSE hook flips this false on error, true on open,
  // so a stale "offline" never flashes before the channel has even tried to open.
  connected: true,
  setConnected: (connected) => set({ connected }),
  openModal: null,
  openModalById: (id) => {
    // A tool whose backend is missing does nothing.
    const tool = findUtility(id);
    if (tool && !availableUtilities(aiAvailableNow()).includes(tool)) return;
    set({ openModal: id });
  },
  closeModal: () => set({ openModal: null }),
  showShortcutLabels:
    readBool(LABELS_KEY),
  setShowShortcutLabels: (v) => {
    cacheBool(LABELS_KEY, v);
    set({ showShortcutLabels: v });
  },
  shortcutsEditing: false,
  setShortcutsEditing: (v) => set({ shortcutsEditing: v }),
  draggingPinnedId: null,
  setDraggingPinnedId: (id) => set({ draggingPinnedId: id }),
  showClockSweep:
    readBool(SWEEP_KEY),
  setShowClockSweep: (v) => {
    cacheBool(SWEEP_KEY, v);
    set({ showClockSweep: v });
  },
  previewHiddenTiles: null,
  setPreviewHiddenTiles: (tiles) => set({ previewHiddenTiles: tiles }),
  applySettings: (settings) => {
    persistTheme(settings.theme);
    cacheBool(LABELS_KEY, settings.showShortcutLabels);
    cacheBool(SWEEP_KEY, settings.showClockSweep);
    cacheAccent(settings.accentColor);
    set({
      theme: settings.theme,
      showShortcutLabels: settings.showShortcutLabels,
      showClockSweep: settings.showClockSweep,
      accentColor: settings.accentColor,
    });
  },
}));
