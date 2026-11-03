import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** Max redirect hops a probe fetch follows before giving up. */
const MAX_HOPS = 3;

/** Resolve a hostname to every address it maps to. Injectable so tests need no DNS. */
export type HostResolver = (host: string) => Promise<string[]>;

const defaultResolver: HostResolver = async (host) =>
  (await lookup(host, { all: true })).map((a) => a.address);

export interface BoundedFetchOptions {
  /** Cap on redirect hops (default 3). */
  maxHops?: number;
  /**
   * Only follow redirects that stay on the original origin. Set for loopback
   * probes so a hostile/buggy local service can't steer the daemon off its origin.
   */
  sameOriginOnly?: boolean;
  /**
   * The one origin allowed to be loopback/private (the user's own shortcut URL,
   * e.g. `http://localhost:3000`). Defaults to the first URL's origin. Every other
   * origin must resolve only to public addresses.
   */
  trustedOrigin?: string;
  /** DNS resolver used for the public-address check (tests inject a fake). */
  resolveHost?: HostResolver;
}

/** Parse an IPv6 literal into 8 16-bit groups, or null when malformed. */
function parseIPv6(input: string): number[] | null {
  let s = input.toLowerCase();
  const zone = s.indexOf("%");
  if (zone !== -1) s = s.slice(0, zone);
  // Embedded dotted IPv4 tail (`::ffff:1.2.3.4`) becomes two hex groups.
  const dotted = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const v4 = parseIPv4(dotted[2]);
    if (!v4) return null;
    s = `${dotted[1]}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] === "" ? [] : halves[0].split(":");
  const tail = halves.length === 2 && halves[1] !== "" ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (groups.length !== 8) return null;
  const out: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    out.push(Number.parseInt(g, 16));
  }
  return out;
}

function parseIPv4(s: string): number[] | null {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  const out = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : Number.NaN));
  return out.every((n) => n >= 0 && n <= 255) ? out : null;
}

function isPrivateV4(o: number[]): boolean {
  const [a, b] = o;
  return (
    a === 0 || // 0.0.0.0/8
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) || // 100.64/10 CGNAT (Tailscale)
    (a === 198 && (b === 18 || b === 19)) || // 198.18/15 benchmarking
    (a === 192 && b === 0 && o[2] === 0) || // 192.0.0/24 IETF protocol
    a >= 224 // 224/4 multicast + 240/4 reserved
  );
}

/**
 * True when `address` is loopback, link-local, private, or unspecified (127/8,
 * 10/8, 172.16/12, 192.168/16, 169.254/16, 0/8, ::1, ::, fc00::/7, fe80::/10),
 * including IPv4 embedded in IPv6 (mapped, compatible, NAT64). Unparseable input
 * counts as private (fail closed).
 */
export function isPrivateAddress(address: string): boolean {
  const host = address.replace(/^\[|\]$/g, "");
  const kind = isIP(host);
  if (kind === 4) {
    const o = parseIPv4(host);
    return o ? isPrivateV4(o) : true;
  }
  if (kind !== 6) return true;
  const g = parseIPv6(host);
  if (!g) return true;
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10
  if (g[0] === 0x2002) return true; // 2002::/16 6to4
  if (g[0] === 0x2001 && g[1] === 0) return true; // 2001::/32 Teredo
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 deprecated site-local
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return true; // 64:ff9b:1::/48 local NAT64
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  const v4 = [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255];
  const zeros5 = g.slice(0, 5).every((x) => x === 0);
  if (zeros5 && (g[5] === 0xffff || g[5] === 0)) return isPrivateV4(v4); // mapped / compatible
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return isPrivateV4(v4); // NAT64
  }
  return false;
}

/** Whether every address `url`'s host resolves to is public. Lookup failure = not safe. */
export async function resolvesPublic(
  url: URL,
  resolveHost: HostResolver = defaultResolver,
): Promise<boolean> {
  let host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (host === "") return false;
  if (isIP(host)) return !isPrivateAddress(host);
  host = host.toLowerCase();
  try {
    const addresses = await resolveHost(host);
    return addresses.length > 0 && addresses.every((a) => !isPrivateAddress(a));
  } catch {
    return false;
  }
}

/**
 * `fetch` with manual, bounded redirect handling. The daemon is the machine's
 * trust boundary, so it must never be steered by a `Location` header. Every hop is
 * limited to `http(s)` (Bun's `fetch` would read `file://`). Any origin other than
 * `trustedOrigin` (default: the first URL's own origin) must resolve only to public
 * addresses, so a redirect or icon URL cannot reach loopback or the LAN, even via a
 * public DNS name. A refused first hop throws; a refused redirect hop hands back the
 * redirect response unfollowed. Redirect bodies are drained so sockets are released.
 */
export async function boundedFetch(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  options: BoundedFetchOptions = {},
): Promise<Response> {
  const maxHops = options.maxHops ?? MAX_HOPS;
  const resolveHost = options.resolveHost ?? defaultResolver;
  const first = new URL(url);
  if (first.protocol !== "http:" && first.protocol !== "https:") {
    throw new Error(`refusing non-http(s) URL: ${first.protocol}`);
  }
  const origin = first.origin;
  const trusted = options.trustedOrigin ?? origin;
  let current = url;
  if (first.origin !== trusted && !(await resolvesPublic(first, resolveHost))) {
    throw new Error("refusing to fetch a loopback or private address");
  }

  for (let hop = 0; ; hop++) {
    const res = await fetchImpl(current, { ...init, redirect: "manual" });
    const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!location || hop >= maxHops) return res;

    let next: URL;
    try {
      next = new URL(location, current);
    } catch {
      return res; // Unparseable Location: hand back the redirect as-is.
    }
    if (next.protocol !== "http:" && next.protocol !== "https:") return res;
    if (options.sameOriginOnly && next.origin !== origin) return res;
    if (next.origin !== trusted && !(await resolvesPublic(next, resolveHost))) return res;

    await res.body?.cancel(); // Release the redirect response before the next hop.
    current = next.href;
  }
}

/**
 * Read at most `maxBytes` of a response body through a streaming reader, then
 * cancel the rest. `truncated` is true when the body was longer than the cap.
 */
export async function readBodyCapped(
  res: Response,
  maxBytes: number,
): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  if (!res.body) return { bytes: new Uint8Array(0), truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (total + value.byteLength > maxBytes) {
        chunks.push(value.subarray(0, maxBytes - total));
        total = maxBytes;
        truncated = true;
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    if (truncated) await reader.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  return { bytes, truncated };
}

/** Max HTML bytes read for a title/icon scan. */
export const HTML_CAP_BYTES = 64 * 1024;

/** Read up to 64 KB of an HTML response as text. */
export async function readHtmlCapped(res: Response): Promise<string> {
  const { bytes } = await readBodyCapped(res, HTML_CAP_BYTES);
  return new TextDecoder().decode(bytes);
}
