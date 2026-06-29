import type { HealthResponse } from "@shared";

/**
 * Fetch daemon health. Always uses a relative `/api` path: Vite proxies it to
 * the daemon in dev, and the daemon serves the SPA same-origin in prod.
 */
export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch("/api/health");
  if (!res.ok) throw new Error(`Health check failed: ${res.status}`);
  return (await res.json()) as HealthResponse;
}
