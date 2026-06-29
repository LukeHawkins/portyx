import { create } from "zustand";

type Theme = "dark" | "light";

interface UiState {
  theme: Theme;
  toggleTheme: () => void;
}

/** Client-only UI state. Dark is the default per the design system. */
export const useUiStore = create<UiState>((set) => ({
  theme: "dark",
  toggleTheme: () => set((s) => ({ theme: s.theme === "dark" ? "light" : "dark" })),
}));
