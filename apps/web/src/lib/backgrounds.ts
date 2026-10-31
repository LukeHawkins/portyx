import { type BackgroundSettings, GRADIENT_PRESETS, type GradientPreset } from "@shared";

/**
 * CSS for every gradient preset. The Record key type makes TypeScript fail the
 * build if a preset id in `GRADIENT_PRESETS` has no CSS. All presets are dark and
 * low-saturation (DESIGN.md §2); the theme-aware scrim sits on top of them.
 */
export const GRADIENT_CSS: Record<GradientPreset, string> = {
  // Identical to the original near-black cool gradient.
  midnight: `radial-gradient(120% 90% at 82% -10%, oklch(0.3 0.06 285 / 0.5), transparent 58%),
    radial-gradient(95% 85% at -12% 112%, oklch(0.26 0.05 210 / 0.42), transparent 55%),
    oklch(0.14 0.012 265)`,
  dusk: `radial-gradient(120% 90% at 85% -10%, oklch(0.32 0.07 330 / 0.5), transparent 58%),
    radial-gradient(95% 85% at -10% 110%, oklch(0.28 0.06 275 / 0.45), transparent 55%),
    oklch(0.15 0.014 295)`,
  aurora: `radial-gradient(120% 90% at 80% -10%, oklch(0.32 0.06 175 / 0.45), transparent 58%),
    radial-gradient(95% 85% at -12% 112%, oklch(0.28 0.06 250 / 0.42), transparent 55%),
    oklch(0.14 0.012 220)`,
  ember: `radial-gradient(120% 90% at 82% -10%, oklch(0.34 0.07 45 / 0.45), transparent 58%),
    radial-gradient(95% 85% at -12% 112%, oklch(0.28 0.07 20 / 0.4), transparent 55%),
    oklch(0.15 0.012 30)`,
  slate: `radial-gradient(120% 90% at 82% -10%, oklch(0.32 0.012 250 / 0.5), transparent 60%),
    radial-gradient(95% 85% at -12% 112%, oklch(0.26 0.01 240 / 0.4), transparent 55%),
    oklch(0.16 0.006 255)`,
  mist: `radial-gradient(120% 90% at 82% -10%, oklch(0.4 0.03 230 / 0.5), transparent 60%),
    radial-gradient(95% 85% at -12% 112%, oklch(0.36 0.03 200 / 0.4), transparent 55%),
    oklch(0.22 0.012 235)`,
};

export const GRADIENT_LABELS: Record<GradientPreset, string> = {
  midnight: "Midnight",
  dusk: "Dusk",
  aurora: "Aurora",
  ember: "Ember",
  slate: "Slate",
  mist: "Mist",
};

/** Curated solid colours that sit well behind the frosted glass tiles. */
export const SOLID_COLORS: ReadonlyArray<{ label: string; value: string }> = [
  { label: "Ink", value: "#0b0d12" },
  { label: "Graphite", value: "#1a1d23" },
  { label: "Navy", value: "#0f1a2e" },
  { label: "Forest", value: "#0f2019" },
  { label: "Plum", value: "#1e1226" },
  { label: "Umber", value: "#241a14" },
];

const CACHE_KEY = "portyx.background";

export interface CachedBackground {
  background: BackgroundSettings;
  /** Selected image filename; only used when `background.mode` is "image". */
  wallpaper: string | null;
}

/**
 * Last known background, cached in localStorage like the theme so a new tab paints
 * the user's choice before the config loads. The config stays the source of truth.
 */
export function readCachedBackground(): CachedBackground | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null") as CachedBackground | null;
    const bg = raw?.background;
    if (
      !bg ||
      !["gradient", "color", "image"].includes(bg.mode) ||
      !(GRADIENT_PRESETS as readonly string[]).includes(bg.gradient) ||
      typeof bg.color !== "string"
    ) {
      return null;
    }
    return { background: bg, wallpaper: typeof raw?.wallpaper === "string" ? raw.wallpaper : null };
  } catch {
    return null;
  }
}

export function writeCachedBackground(value: CachedBackground): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(CACHE_KEY, JSON.stringify(value));
}
