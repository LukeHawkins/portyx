import { DEFAULT_BACKGROUND } from "@shared";
import { useQuery } from "@tanstack/react-query";
import { fetchConfig, wallpaperUrl } from "@web/lib/api";
import {
  GRADIENT_CSS,
  readCachedBackground,
  scrimVars,
  writeCachedBackground,
} from "@web/lib/backgrounds";
import { useUiStore } from "@web/store/ui";
import { type CSSProperties, useEffect, useState } from "react";

/**
 * The full-bleed background layer. Paints the configured gradient preset, solid
 * colour, or selected image behind a scrim so the glass chrome stays legible
 * (DESIGN.md §2). An image shows only when mode is "image" AND a wallpaper is
 * selected; there is no first-image fallback. Before the config loads it paints
 * the cached choice (localStorage), else the default gradient. In the light theme
 * `background.lightGradient` replaces `background.gradient` when it is set.
 */
export function Wallpaper() {
  const config = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  const theme = useUiStore((s) => s.theme);

  // Paint the cached choice until the config loads (no flash of the default on a new tab).
  const [cached] = useState(readCachedBackground);
  const loaded = config.data?.settings;
  const background = loaded
    ? (loaded.background ?? DEFAULT_BACKGROUND)
    : (cached?.background ?? DEFAULT_BACKGROUND);
  const wallpaper = loaded ? loaded.wallpaper : (cached?.wallpaper ?? null);
  const image = background.mode === "image" ? wallpaper : null;
  const overlayOpacity = config.data?.settings.overlayOpacity ?? 1;

  useEffect(() => {
    if (loaded) writeCachedBackground({ background, wallpaper });
  }, [loaded, background, wallpaper]);

  // In the light theme, `lightGradient` (when set) replaces `gradient`.
  const gradient = (theme === "light" && background.lightGradient) || background.gradient;
  const base = background.mode === "color" ? background.color : GRADIENT_CSS[gradient];

  return (
    <div
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      style={{ background: base }}
      data-background-mode={background.mode}
      data-background-value={background.mode === "color" ? background.color : gradient}
      aria-hidden
    >
      {image && (
        <img
          key={image}
          src={wallpaperUrl(image)}
          alt=""
          className="wallpaper-img absolute inset-0 h-full w-full object-cover"
        />
      )}
      <div
        className="wallpaper-scrim absolute inset-0"
        style={scrimVars(background.mode, overlayOpacity) as CSSProperties}
      />
    </div>
  );
}
