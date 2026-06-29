import { create } from "zustand";

type Theme = "dark" | "light";

/** Where the chosen theme persists (also read by the no-flash script in index.html). */
const STORAGE_KEY = "portyx.theme";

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
}

/**
 * Client-only UI state. Dark is the identity/default; the light toggle persists
 * to localStorage so a reload keeps the choice (Phase 8 will unify this with the
 * daemon config + SSE). The active class is applied to <html> by `useApplyTheme`.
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
}));
