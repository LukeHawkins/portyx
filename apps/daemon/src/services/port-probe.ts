import { connect } from "node:net";
import { boundedFetch, readBodyCapped, readHtmlCapped } from "./bounded-fetch";
import { LSOF_BIN } from "./macos-tools";

/**
 * The daemon's native localhost-probing primitives: what's listening (`lsof`),
 * whether a port actually accepts a connection (TCP connect), and any HTTP
 * title/favicon a web service exposes. The status engine (`service-monitor.ts`)
 * composes these on an interval; keeping them here — pure parser plus thin
 * shell-out/socket wrappers — makes the parsing logic testable without the OS.
 */

/** A port discovered listening by `lsof`, with the owning process command. */
export interface ListeningPort {
  port: number;
  /** The `lsof` COMMAND column (e.g. `node`, `Postgres`) — a default name. */
  command: string;
}

/** Best-effort metadata scraped from a web service's root document. */
export interface ServiceMeta {
  /** The page `<title>`, when the service serves HTML. */
  title?: string;
  /** Absolute favicon URL on the service's own origin, when one is found. */
  icon?: string;
  /** True when the port answered the HTTP request (any status), so it is a web server. */
  http?: boolean;
}

/**
 * The probing surface the status engine depends on. Defaulted to the real
 * macOS-backed implementation below; tests inject fakes so the engine can be
 * exercised without `lsof`, sockets, or HTTP.
 */
export interface ServiceProbes {
  discover(): Promise<ListeningPort[]>;
  probe(port: number): Promise<boolean>;
  meta(port: number): Promise<ServiceMeta>;
}

/** `lsof` escapes spaces and other specials in command names as `\xHH`; undo that. */
function decodeLsofName(raw: string): string {
  return raw.replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

/**
 * Parse `lsof -iTCP -sTCP:LISTEN -P -n +c 0` output into the set of listening
 * ports. Deduped by port (one process listens on both IPv4 and IPv6, and `lsof`
 * emits a row for each), keeping the first command seen and sorted ascending.
 * `+c 0` un-truncates the COMMAND column; its internal spaces stay escaped as
 * `\x20`, so the command is still a single whitespace-delimited token we decode.
 * Pure: the shell-out lives in `discoverListeningPorts`, this just reads its text.
 */
export function parseLsofListening(stdout: string): ListeningPort[] {
  const byPort = new Map<number, string>();
  for (const line of stdout.split("\n")) {
    const trimmed = line.trim();
    // Skip blanks and the header row (`COMMAND PID USER …`).
    if (trimmed === "" || trimmed.startsWith("COMMAND")) continue;
    // The NAME column ends with `…:<port> (LISTEN)` for both `127.0.0.1:3000`
    // and `*:5432` / `[::1]:3000` forms; grab the final port number.
    const match = trimmed.match(/:(\d+)\s*\(LISTEN\)$/);
    if (!match) continue;
    const port = Number(match[1]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
    const command = decodeLsofName(trimmed.split(/\s+/)[0]);
    if (!byPort.has(port)) byPort.set(port, command);
  }
  return [...byPort].map(([port, command]) => ({ port, command })).sort((a, b) => a.port - b.port);
}

/** Kill `lsof` after this long. */
const LSOF_TIMEOUT_MS = 5000;
/** Read at most this much `lsof` output (4 MB). */
const LSOF_MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

/**
 * Discover currently-listening TCP ports via `lsof`. `-P -n` keep it fast and
 * numeric (no port-name or DNS resolution). `lsof` exits non-zero when it can't
 * stat some descriptors but still prints the rest, so the exit code is ignored
 * and only stdout is parsed.
 */
export async function discoverListeningPorts(): Promise<ListeningPort[]> {
  try {
    // Absolute path: a PATH lookup would run whatever `lsof` an attacker-writable
    // PATH entry provides. The timeout kills a hung lsof; the cap bounds its output.
    const proc = Bun.spawn([LSOF_BIN, "-iTCP", "-sTCP:LISTEN", "-P", "-n", "+c", "0"], {
      stdout: "pipe",
      stderr: "ignore",
      timeout: LSOF_TIMEOUT_MS,
      killSignal: "SIGKILL",
    });
    const { bytes, truncated } = await readBodyCapped(
      new Response(proc.stdout),
      LSOF_MAX_OUTPUT_BYTES,
    );
    if (truncated) proc.kill("SIGKILL");
    await proc.exited;
    let text = new TextDecoder().decode(bytes);
    // A capped read can end mid-line; drop the partial last line.
    if (truncated) text = text.slice(0, text.lastIndexOf("\n") + 1);
    return parseLsofListening(text);
  } catch {
    // lsof missing or unspawnable → no discoveries, never a daemon crash.
    return [];
  }
}

/** Attempt a single TCP connect to `host:port`; resolves true iff it connects. */
function connectOnce(host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const socket = connect({ host, port });
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

/** The per-host connect primitive — injectable so the v4/v6 ordering is testable. */
export type ConnectFn = (host: string, port: number, timeoutMs: number) => Promise<boolean>;

/**
 * Health-probe a port with a bare TCP connect to loopback: a process can hold a
 * listening socket while wedged, so an accepted connection is the real "up"
 * signal. Tries IPv4 (`127.0.0.1`) first — the overwhelmingly common case — and
 * only falls back to IPv6 (`::1`) if v4 refuses/times out, so a v4-only service
 * no longer pays the full `::1` timeout (a socket + an armed timer) every scan
 * cycle; the rarer IPv6-only dev server (`[::1]:port`) still resolves, just a
 * little later. Resolves false only if both refuse/time out; never rejects.
 */
export async function probePort(
  port: number,
  timeoutMs = 800,
  connectFn: ConnectFn = connectOnce,
): Promise<boolean> {
  if (await connectFn("127.0.0.1", port, timeoutMs)) return true;
  return connectFn("::1", port, timeoutMs);
}

/** One parsed start tag: lowercase name plus lowercase-keyed attributes. */
interface Tag {
  name: string;
  attrs: Map<string, string>;
  /** Index just past the tag's `>`. */
  end: number;
}

const isSpace = (c: string) => c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";

/**
 * Linear-time start-tag scanner. Every character is visited a bounded number of
 * times (no backtracking), so pathological input cannot stall the daemon the way
 * the old `[^>]+`-then-literal regexes did. Skips comments; an unterminated tag
 * or quote ends the scan.
 */
function* scanTags(html: string): Generator<Tag> {
  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt === -1 || lt + 1 >= n) return;
    i = lt + 1;
    if (html.startsWith("!--", i)) {
      const close = html.indexOf("-->", i + 3);
      if (close === -1) return;
      i = close + 3;
      continue;
    }
    let j = i;
    while (j < n && /[A-Za-z0-9]/.test(html[j])) j++;
    if (j === i) continue; // `<` not followed by a tag name
    const name = html.slice(i, j).toLowerCase();
    const attrs = new Map<string, string>();
    let closed = false;
    while (j < n) {
      while (j < n && (isSpace(html[j]) || html[j] === "/")) j++;
      if (j >= n) break;
      if (html[j] === ">") {
        j++;
        closed = true;
        break;
      }
      const nameStart = j;
      while (j < n && !isSpace(html[j]) && html[j] !== "=" && html[j] !== ">" && html[j] !== "/") {
        j++;
      }
      const attr = html.slice(nameStart, j).toLowerCase();
      if (j === nameStart) {
        j++; // stray `=`: skip it so the scan always advances
        continue;
      }
      while (j < n && isSpace(html[j])) j++;
      let value = "";
      if (html[j] === "=") {
        j++;
        while (j < n && isSpace(html[j])) j++;
        const q = html[j];
        if (q === '"' || q === "'") {
          const close = html.indexOf(q, j + 1);
          if (close === -1) return; // unterminated quote: nothing more to read
          value = html.slice(j + 1, close);
          j = close + 1;
        } else {
          const vStart = j;
          while (j < n && !isSpace(html[j]) && html[j] !== ">") j++;
          value = html.slice(vStart, j);
        }
      }
      if (!attrs.has(attr)) attrs.set(attr, value);
    }
    if (!closed) return;
    i = j;
    yield { name, attrs, end: j };
  }
}

/** Separators that split a site name from a page tagline in a `<title>`. */
const TITLE_SEPARATORS = [" · ", " | ", " - ", " – ", " — ", ": "];

/**
 * Cut a page title at its first separator and keep the first part (a tile name must be
 * short): "GitHub · Change is constant. · GitHub" becomes "GitHub". A first part under
 * 2 characters keeps the whole title.
 */
export function shortenTitle(title: string): string {
  let cut = -1;
  for (const sep of TITLE_SEPARATORS) {
    const at = title.indexOf(sep);
    if (at !== -1 && (cut === -1 || at < cut)) cut = at;
  }
  if (cut === -1) return title;
  const first = title.slice(0, cut).trim();
  return first.length >= 2 ? first : title;
}

/** Extract and trim the `<title>` text from an HTML document, if present. */
export function extractTitle(html: string): string | undefined {
  for (const tag of scanTags(html)) {
    if (tag.name !== "title") continue;
    const close = html.indexOf("<", tag.end);
    if (close === -1) return undefined;
    const title = html.slice(tag.end, close).trim();
    return title ? shortenTitle(title) : undefined;
  }
  return undefined;
}

/**
 * Resolve a favicon URL from an HTML document: the first `<link rel="…icon…">`
 * href resolved against `base`, falling back to the conventional `/favicon.ico`.
 */
export function extractIcon(html: string, base: string): string {
  let href: string | undefined;
  for (const tag of scanTags(html)) {
    if (tag.name !== "link") continue;
    const h = tag.attrs.get("href");
    if ((tag.attrs.get("rel") ?? "").toLowerCase().includes("icon") && h) {
      href = h;
      break;
    }
  }
  try {
    return href ? new URL(href, base).href : new URL("/favicon.ico", base).href;
  } catch {
    return new URL("/favicon.ico", base).href;
  }
}

/**
 * Fetch best-effort metadata (title + favicon) from a service's root, for naming
 * and iconography. Only HTML responses yield a title; non-HTTP or non-HTML
 * services (databases, etc.) resolve to an empty object. Bounded by `timeoutMs`
 * so a slow or silent port never stalls a scan, and never rejects.
 */
export async function fetchServiceMeta(port: number, timeoutMs = 1200): Promise<ServiceMeta> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const base = `http://127.0.0.1:${port}/`;
    // Manual, same-origin-only redirects: a wedged/hostile local service must not
    // be able to redirect the daemon's probe off loopback (limited SSRF guard).
    const res = await boundedFetch(
      fetch,
      base,
      { signal: controller.signal },
      { sameOriginOnly: true },
    );
    if (!(res.headers.get("content-type") ?? "").includes("text/html")) {
      // Drain the body so the socket is released, then bail — no HTML, no meta.
      await res.body?.cancel();
      return { http: true };
    }
    const html = await readHtmlCapped(res);
    return { http: true, title: extractTitle(html), icon: extractIcon(html, base) };
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

/** The real macOS-backed probing surface used by the running daemon. */
export const defaultProbes: ServiceProbes = {
  discover: discoverListeningPorts,
  probe: probePort,
  meta: fetchServiceMeta,
};
