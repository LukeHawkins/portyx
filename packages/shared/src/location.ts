/**
 * Place search contract. The user types a city name in Settings or in the
 * first-run welcome card; the daemon looks it up (Open-Meteo geocoding, HTTPS)
 * and returns candidates, so nobody has to type latitude and longitude.
 */

/** `GET /api/location/search?q=<text>` (q: 2 to 100 characters). */
export interface LocationSearchResponse {
  results: LocationSearchResult[];
}

export interface LocationSearchResult {
  /** Display label, for example "Lisbon, Portugal". */
  label: string;
  /** Rounded to 2 decimals (about 1 km) before it is stored or sent anywhere. */
  lat: number;
  lon: number;
  /** Country or region, when the geocoder returns one. */
  country?: string;
}
