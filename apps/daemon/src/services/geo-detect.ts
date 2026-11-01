import type { GeoLocation } from "@shared";

interface IpLookupResponse {
  success: boolean;
  city: string;
  latitude: number;
  longitude: number;
}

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
    return { lat: data.latitude, lon: data.longitude, label: data.city };
  } catch {
    return null;
  }
}
