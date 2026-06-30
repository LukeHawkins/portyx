import type { GeoLocation } from "@shared";

interface IpApiResponse {
  status: "success" | "fail";
  city: string;
  lat: number;
  lon: number;
}

/**
 * Detect approximate location from the machine's outbound IP via ip-api.com.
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
      res = await fetchImpl("http://ip-api.com/json?fields=status,city,lat,lon", {
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) return null;
    const data = (await res.json()) as IpApiResponse;
    if (
      data.status !== "success" ||
      !data.city ||
      typeof data.lat !== "number" ||
      typeof data.lon !== "number"
    ) {
      return null;
    }
    return { lat: data.lat, lon: data.lon, label: data.city };
  } catch {
    return null;
  }
}
