import { create } from "zustand";

type Theme = "dark" | "light";

/** Where the chosen theme persists (also read by the no-flash script in index.html). */
const STORAGE_KEY = "portyx.theme";
const LABELS_KEY = "portyx.showShortcutLabels";
const SWEEP_KEY = "portyx.showClockSweep";

function readStoredTheme(): Theme {
  if (typeof localStorage === "undefined") return "dark";
  return localStorage.getItem(STORAGE_KEY) === "light" ? "light" : "dark";
}

function persistTheme(theme: Theme): void {
  if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, theme);
}

interface UiState {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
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
}

/**
 * Client-only UI state. Dark is the identity/default; the light toggle persists to
 * localStorage for instant no-flash on load and falls back gracefully when the daemon
 * is offline. The controls strip also PATCHes the daemon config so theme propagates
 * over SSE to every open tab; `useDaemonEvents` syncs incoming config events back here.
 * The active class is applied to <html> by `useApplyTheme`.
 */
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
  // Optimistically connected: the SSE hook flips this false on error, true on open,
  // so a stale "offline" never flashes before the channel has even tried to open.
  connected: true,
  setConnected: (connected) => set({ connected }),
  openModal: null,
  openModalById: (id) => set({ openModal: id }),
  closeModal: () => set({ openModal: null }),
  showShortcutLabels:
    typeof localStorage !== "undefined"
      ? localStorage.getItem(LABELS_KEY) !== "false"
      : true,
  setShowShortcutLabels: (v) => {
    if (typeof localStorage !== "undefined") localStorage.setItem(LABELS_KEY, String(v));
    set({ showShortcutLabels: v });
  },
  shortcutsEditing: false,
  setShortcutsEditing: (v) => set({ shortcutsEditing: v }),
  draggingPinnedId: null,
  setDraggingPinnedId: (id) => set({ draggingPinnedId: id }),
  showClockSweep:
    typeof localStorage !== "undefined"
      ? localStorage.getItem(SWEEP_KEY) !== "false"
      : true,
  setShowClockSweep: (v) => {
    if (typeof localStorage !== "undefined") localStorage.setItem(SWEEP_KEY, String(v));
    set({ showClockSweep: v });
  },
}));
