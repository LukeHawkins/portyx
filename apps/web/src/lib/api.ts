import type {
  HealthResponse,
  PortyxConfig,
  ServicesResponse,
  WallpaperListResponse,
} from "@shared";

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

/** Fetch the current localhost services snapshot (live up/down + pins). */
export async function fetchServices(): Promise<ServicesResponse> {
  const res = await fetch("/api/services");
  if (!res.ok) throw new Error(`Services fetch failed: ${res.status}`);
  return (await res.json()) as ServicesResponse;
}

/** Parse a daemon `{ error, code }` body into a thrown Error (best effort). */
async function throwApiError(res: Response, fallback: string): Promise<never> {
  const detail = await res
    .json()
    .then((b) => (b as { error?: string }).error)
    .catch(() => undefined);
  throw new Error(detail ?? `${fallback}: ${res.status}`);
}

/** Pin a service by port (optionally named), or update its name if already pinned. */
export async function pinService(port: number, name?: string): Promise<ServicesResponse> {
  const res = await fetch("/api/services", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(name ? { port, name } : { port }),
  });
  if (!res.ok) return throwApiError(res, "Pin failed");
  return (await res.json()) as ServicesResponse;
}

/** Set (or clear, with `null`) a pinned service's name override. */
export async function renameService(port: number, name: string | null): Promise<ServicesResponse> {
  const res = await fetch(`/api/services/${port}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) return throwApiError(res, "Rename failed");
  return (await res.json()) as ServicesResponse;
}

/** Unpin a service by port. */
export async function unpinService(port: number): Promise<ServicesResponse> {
  const res = await fetch(`/api/services/${port}`, { method: "DELETE" });
  if (!res.ok) return throwApiError(res, "Unpin failed");
  return (await res.json()) as ServicesResponse;
}
