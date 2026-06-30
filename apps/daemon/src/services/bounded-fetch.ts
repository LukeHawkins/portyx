/** Max redirect hops a probe fetch follows before giving up. */
const MAX_HOPS = 3;

export interface BoundedFetchOptions {
  /** Cap on redirect hops (default 3). */
  maxHops?: number;
  /**
   * Only follow redirects that stay on the original origin. Set for loopback
   * probes so a hostile/buggy local service can't steer the daemon off its origin.
   */
  sameOriginOnly?: boolean;
}

/**
 * `fetch` with manual, bounded redirect handling. The daemon is the machine's
 * trust boundary, so it must never be steered by a `Location` header into an
 * unbounded redirect chain — or, for a loopback probe, off its origin to an
 * address it shouldn't reach (a limited SSRF surface). This follows at most
 * `maxHops` redirects, only to `http(s)` targets (and only same-origin ones when
 * `sameOriginOnly`), then returns whatever it last received so the caller can
 * decide. Intermediate redirect bodies are drained so sockets are released.
 */
export async function boundedFetch(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  options: BoundedFetchOptions = {},
): Promise<Response> {
  const maxHops = options.maxHops ?? MAX_HOPS;
  const origin = new URL(url).origin;
  let current = url;

  for (let hop = 0; ; hop++) {
    const res = await fetchImpl(current, { ...init, redirect: "manual" });
    const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!location || hop >= maxHops) return res;

    let next: URL;
    try {
      next = new URL(location, current);
    } catch {
      return res; // Unparseable Location — hand back the redirect as-is.
    }
    if (next.protocol !== "http:" && next.protocol !== "https:") return res;
    if (options.sameOriginOnly && next.origin !== origin) return res;

    await res.body?.cancel(); // Release the redirect response before the next hop.
    current = next.href;
  }
}
