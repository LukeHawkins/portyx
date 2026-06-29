import type { HealthResponse, PortyxConfig, WallpaperListResponse } from "@shared";

/**
 * Fetch daemon health. Always uses a relative `/api` path: Vite proxies it to
 * the daemon in dev, and the daemon serves the SPA same-origin in prod.
 */
export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch("/api/health");
  if (!res.ok) throw new Error(`Health check failed: ${res.status}`);
  return (await res.json()) as HealthResponse;
}

/** Fetch the full persisted config (settings, services, shortcuts). */
export async function fetchConfig(): Promise<PortyxConfig> {
  const res = await fetch("/api/config");
  if (!res.ok) throw new Error(`Config fetch failed: ${res.status}`);
  return (await res.json()) as PortyxConfig;
}

/** Fetch the list of available wallpaper filenames. */
export async function fetchWallpapers(): Promise<WallpaperListResponse> {
  const res = await fetch("/api/wallpapers");
  if (!res.ok) throw new Error(`Wallpaper list failed: ${res.status}`);
  return (await res.json()) as WallpaperListResponse;
}

/** URL the daemon serves a downscaled copy of `name` from. */
export function wallpaperUrl(name: string): string {
  return `/api/wallpapers/${encodeURIComponent(name)}`;
}
