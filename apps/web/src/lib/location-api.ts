import type { LocationSearchResponse, LocationSearchResult, PortyxConfig } from "@shared";
import { detectLocation, patchConfig } from "@web/lib/api";

/** Shortest query the daemon accepts (`GET /api/location/search?q=`: 2 to 100 characters). */
export const MIN_QUERY = 2;
export const MAX_QUERY = 100;

/** Text for a query the daemon would refuse, or null when the query is fine. */
export function queryProblem(q: string): string | null {
  const t = q.trim();
  if (t.length < MIN_QUERY) return "Type at least 2 letters of a city name.";
  if (t.length > MAX_QUERY) return "Use 100 letters or fewer.";
  return null;
}

/** Search places by name. Throws an Error with a plain message when the lookup fails. */
export async function searchLocations(q: string): Promise<LocationSearchResult[]> {
  const res = await fetch(`/api/location/search?q=${encodeURIComponent(q.trim())}`);
  if (!res.ok) {
    const detail = await res
      .json()
      .then((b) => (b as { error?: string }).error)
      .catch(() => undefined);
    throw new Error(detail ?? "Place search failed. Check your connection and try again.");
  }
  return ((await res.json()) as LocationSearchResponse).results ?? [];
}

/** Save a searched place as the manual location (turns IP auto-detect off). */
export function saveLocation(place: LocationSearchResult): Promise<PortyxConfig> {
  return patchConfig({
    location: { label: place.label, lat: place.lat, lon: place.lon, auto: false },
  });
}

/** Run the IP lookup once. The daemon saves the location it finds, with auto-detect left off. */
export function detectMyLocation(): Promise<PortyxConfig> {
  return detectLocation();
}
