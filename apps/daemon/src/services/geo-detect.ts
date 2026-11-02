import type { DaemonEvent, GeoLocation, PortyxConfig } from "@shared";

interface IpLookupResponse {
  success: boolean;
  city: string;
  latitude: number;
  longitude: number;
}

/**
 * Whether a fresh config turns on IP auto-detect (`location.auto`). The one place to
 * flip the default; `defaultConfig()` reads it. Off (owner, 2026-11-03): a fresh
 * install makes no IP lookup until the user clicks "Detect my location".
 */
export const LOCATION_AUTO_DEFAULT = false;

/** Round a coordinate to 2 decimals (about 1 km) before it is stored or exported. */
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** HTTPS, free, no key. The fields used are `success`, `city`, `latitude`, `longitude`. */
export const IP_LOOKUP_URL = "https://ipwho.is/?fields=success,city,latitude,longitude";

/**
 * Detect approximate location from the machine's outbound IP via ipwho.is (HTTPS).
 * Returns null on any network failure or unexpected response — callers treat
 * null as "keep using whatever location is already configured".
 */
export async function detectLocationByIp(
  fetchImpl: typeof fetch = fetch,
): Promise<GeoLocation | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    let res: Response;
    try {
      res = await fetchImpl(IP_LOOKUP_URL, {
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) return null;
    const data = (await res.json()) as IpLookupResponse;
    if (
      data.success !== true ||
      !data.city ||
      typeof data.latitude !== "number" ||
      typeof data.longitude !== "number"
    ) {
      return null;
    }
    return { lat: round2(data.latitude), lon: round2(data.longitude), label: data.city };
  } catch {
    return null;
  }
}

/**
 * Startup auto-detect: runs the IP lookup only when the stored `location.auto` is
 * true. Coordinates equal to the London default no longer count: that sent an IP
 * lookup (and a real location) out of demo and screenshot setups. Never throws.
 */
export async function autoDetectLocationAtStartup(deps: {
  store: {
    read(): Promise<{ settings: { location: { auto?: boolean } } }>;
    patchSettings(patch: { location: GeoLocation & { auto: boolean } }): Promise<PortyxConfig>;
  };
  publish(event: DaemonEvent): void;
  detect?: () => Promise<GeoLocation | null>;
}): Promise<void> {
  try {
    const config = await deps.store.read();
    if (config.settings.location.auto !== true) return;
    const detected = await (deps.detect ?? detectLocationByIp)();
    if (!detected) return;
    const next = await deps.store.patchSettings({ location: { ...detected, auto: true } });
    deps.publish({ type: "config", data: next });
  } catch {
    // Background work: a failure never reaches the caller.
  }
}
