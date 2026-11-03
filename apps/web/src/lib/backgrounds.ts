import { type BackgroundSettings, GRADIENT_PRESETS, type GradientPreset } from "@shared";
import { isHexColor } from "@web/lib/color";

/**
 * CSS for every gradient preset. The Record key type makes TypeScript fail the
 * build if a preset id in `GRADIENT_PRESETS` has no CSS. Every preset is a deep, rich
 * colour field with soft light, clearly visible behind the glass (DESIGN.md §2).
 */
export const GRADIENT_CSS: Record<GradientPreset, string> = {
  // Identical to the original near-black cool gradient.
  midnight: `radial-gradient(120% 90% at 82% -10%, oklch(0.3 0.06 285 / 0.5), transparent 58%),
    radial-gradient(95% 85% at -12% 112%, oklch(0.26 0.05 210 / 0.42), transparent 55%),
    oklch(0.14 0.012 265)`,
  // Deep violet-plum field, warm rose glow from the top-right, indigo pool bottom-left.
  dusk: `radial-gradient(110% 85% at 88% -8%, oklch(0.52 0.15 350 / 0.85), transparent 62%),
    radial-gradient(95% 80% at -8% 108%, oklch(0.42 0.14 285 / 0.8), transparent 60%),
    oklch(0.22 0.05 305)`,
  // Deep teal sea, green light from the top edge, blue glow bottom-left.
  aurora: `radial-gradient(120% 80% at 70% -12%, oklch(0.56 0.12 170 / 0.85), transparent 62%),
    radial-gradient(90% 80% at -10% 105%, oklch(0.44 0.13 245 / 0.8), transparent 60%),
    oklch(0.2 0.045 215)`,
  // Dark oxblood field, amber ember glow rising from the bottom-right corner.
  ember: `radial-gradient(110% 85% at 95% 112%, oklch(0.6 0.15 55 / 0.85), transparent 62%),
    radial-gradient(90% 75% at -5% -8%, oklch(0.4 0.13 25 / 0.8), transparent 60%),
    oklch(0.21 0.05 28)`,
  // Cool steel blue-grey, a pale glow from the top-left, calm and neutral.
  slate: `radial-gradient(115% 85% at 10% -10%, oklch(0.55 0.04 245 / 0.85), transparent 62%),
    radial-gradient(95% 80% at 105% 110%, oklch(0.42 0.04 255 / 0.8), transparent 60%),
    oklch(0.25 0.022 250)`,
  // Light fog: the airy, brightest preset, soft blue-silver with a cool mint haze.
  mist: `radial-gradient(120% 90% at 80% -10%, oklch(0.62 0.06 225 / 0.85), transparent 62%),
    radial-gradient(100% 85% at -10% 110%, oklch(0.56 0.07 195 / 0.8), transparent 60%),
    oklch(0.4 0.04 230)`,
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
  { label: "Ink", value: "#161b26" },
  { label: "Graphite", value: "#2e343f" },
  { label: "Navy", value: "#1c3560" },
  { label: "Forest", value: "#1d4a37" },
  { label: "Plum", value: "#4a2a5c" },
  { label: "Umber", value: "#5a3a26" },
];

/**
 * The one scrim rule. Image mode gets the full photo-strength scrim so any photo
 * stays legible. Gradient and colour mode get a light base scrim (the presets are
 * designed for legibility) and no desaturation. `overlayOpacity` scales either.
 */
export const SCRIM_STRENGTH: Record<BackgroundSettings["mode"], number> = {
  image: 1,
  gradient: 0.25,
  color: 0.25,
};

export function scrimVars(
  mode: BackgroundSettings["mode"],
  overlayOpacity: number,
): Record<"--scrim-alpha" | "--scrim-sat", number | string> {
  return {
    "--scrim-alpha": overlayOpacity * SCRIM_STRENGTH[mode],
    // Empty string leaves the CSS default saturate (dark 0.6, light 0.8) in place.
    "--scrim-sat": mode === "image" ? "" : 1,
  };
}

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
      !isHexColor(bg.color)
    ) {
      return null;
    }
    // A stale or hand-edited `lightGradient` must not reach the painter: drop it unless it is a preset.
    const light = (GRADIENT_PRESETS as readonly string[]).includes(bg.lightGradient as string)
      ? bg.lightGradient
      : null;
    return {
      background: { ...bg, lightGradient: light },
      wallpaper: typeof raw?.wallpaper === "string" ? raw.wallpaper : null,
    };
  } catch {
    return null;
  }
}

export function writeCachedBackground(value: CachedBackground): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(CACHE_KEY, JSON.stringify(value));
}
