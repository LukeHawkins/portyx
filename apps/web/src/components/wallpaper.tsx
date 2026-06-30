import { useQuery } from "@tanstack/react-query";
import type { CSSProperties } from "react";
import { fetchConfig, fetchWallpapers, wallpaperUrl } from "@web/lib/api";

/**
 * The full-bleed wallpaper layer. Renders the configured wallpaper (or the first
 * available one as a default) behind a dark scrim so the glass chrome stays
 * legible over any image — and falls back to a near-black cool gradient when no
 * wallpaper is available or the daemon is offline (DESIGN.md §2).
 */
export function Wallpaper() {
  const config = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  const wallpapers = useQuery({ queryKey: ["wallpapers"], queryFn: fetchWallpapers });

  const selected = config.data?.settings.wallpaper ?? wallpapers.data?.wallpapers[0] ?? null;
  const overlayOpacity = config.data?.settings.overlayOpacity ?? 1;

  return (
    <div
      className="wallpaper-base pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      aria-hidden
    >
      {selected && (
        <img
          key={selected}
          src={wallpaperUrl(selected)}
          alt=""
          className="wallpaper-img absolute inset-0 h-full w-full object-cover"
        />
      )}
      <div
        className="wallpaper-scrim absolute inset-0"
        style={{ "--scrim-alpha": overlayOpacity } as CSSProperties}
      />
    </div>
  );
}
