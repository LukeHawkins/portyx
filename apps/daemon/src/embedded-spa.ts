import { stat } from "node:fs/promises";
import { isAbsolute, join, resolve, sep } from "node:path";
import type { EmbeddedSpa } from "@daemon/build-info";
import type { Context } from "hono";

const IMMUTABLE = "public, max-age=31536000, immutable";
const REVALIDATE = "no-cache";

/** Build-time precompressed siblings (`app.js.br`, `app.js.gz`) are never served as files of their own. */
export function isPrecompressed(name: string): boolean {
  return name.endsWith(".br") || name.endsWith(".gz");
}

/** The precompressed encodings the client accepts, best first. */
function acceptedEncodings(
  header: string | undefined,
): Array<{ suffix: ".br" | ".gz"; name: string }> {
  if (!header) return [];
  const accepted = new Set<string>();
  for (const part of header.split(",")) {
    const [token, ...params] = part.trim().toLowerCase().split(";");
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    if (q !== undefined && Number(q.slice(2)) === 0) continue;
    if (token) accepted.add(token.trim());
  }
  const out: Array<{ suffix: ".br" | ".gz"; name: string }> = [];
  if (accepted.has("br")) out.push({ suffix: ".br", name: "br" });
  if (accepted.has("gzip") || accepted.has("x-gzip")) out.push({ suffix: ".gz", name: "gzip" });
  return out;
}

/** Look up a file path for a suffix (`""` is the plain file). Returns null when it does not exist. */
export type FileLookup = (suffix: "" | ".br" | ".gz") => Promise<string | null> | string | null;

/**
 * Respond with a SPA file. When a precompressed `.br` or `.gz` sibling exists and the
 * client accepts it, send that with `Content-Encoding` (no per-request compression).
 * The caller's `compress()` middleware skips a response that already has an encoding.
 */
export async function fileResponse(
  c: Context,
  lookup: FileLookup,
  type: string,
  cacheControl: string,
): Promise<Response | null> {
  const plain = await lookup("");
  if (plain === null) return null;
  const headers: Record<string, string> = {
    "content-type": type,
    "Cache-Control": cacheControl,
    Vary: "Accept-Encoding",
  };
  for (const { suffix, name } of acceptedEncodings(c.req.header("accept-encoding"))) {
    const path = await lookup(suffix);
    if (path !== null) {
      return new Response(Bun.file(path), { headers: { ...headers, "Content-Encoding": name } });
    }
  }
  return new Response(Bun.file(plain), { headers });
}

function cacheFor(path: string): string {
  return path.startsWith("/assets/") ? IMMUTABLE : REVALIDATE;
}

/**
 * Serve the SPA from files embedded in the compiled binary. A request path maps to
 * a manifest key, so only files the build embedded can be served (no disk access,
 * no path traversal). Unknown non-API paths get `index.html` (client-side routes).
 *
 * `app.ts` puts `compress()` in front of this (used only for files with no
 * precompressed sibling), exactly like the disk path.
 */
export function embeddedSpaHandler(spa: EmbeddedSpa) {
  const index = spa["index.html"];
  const lookupFor =
    (key: string): FileLookup =>
    (suffix) => {
      const name = `${key}${suffix}`;
      // Own keys only: `constructor` or `__proto__` must never reach Bun.file.
      return Object.hasOwn(spa, name) ? (spa[name] as string) : null;
    };
  return async (c: Context): Promise<Response> => {
    const path = c.req.path;
    // Unknown API paths are a real 404; everything else is a SPA route.
    if (path.startsWith("/api/")) return c.notFound();
    const key = safeDecode(path.slice(1));
    if (key && key !== "index.html" && !isPrecompressed(key) && Object.hasOwn(spa, key)) {
      // Bun derives the type from the extension (`.js` → text/javascript;charset=utf-8).
      const res = await fileResponse(c, lookupFor(key), Bun.file(key).type, cacheFor(path));
      if (res) return res;
    }
    // A missing hashed asset (an old tab after an upgrade) is a 404, never index.html
    // under the immutable /assets/* cache header.
    if (!index || path.startsWith("/assets/")) return c.notFound();
    // Always revalidate: it references the hashed asset names, which change per build.
    return (
      (await fileResponse(c, lookupFor("index.html"), "text/html; charset=utf-8", REVALIDATE)) ??
      c.notFound()
    );
  };
}

/**
 * Serve the SPA from a folder on disk (`PORTYX_WEB_DIST` or a source run). Same rules as
 * the embedded handler: `index.html` and every non-`/assets` file revalidate, `/assets`
 * is immutable, precompressed siblings are negotiated, unknown paths get `index.html`.
 */
export function diskSpaHandler(root: string) {
  // `resolve` drops a trailing slash: `normalize` kept it, so every file failed the prefix check.
  const base = resolve(root);
  const lookupFor =
    (rel: string): FileLookup =>
    async (suffix) => {
      const full = join(base, `${rel}${suffix}`);
      if (!full.startsWith(base + sep)) return null;
      try {
        return (await stat(full)).isFile() ? full : null;
      } catch {
        return null;
      }
    };
  return async (c: Context): Promise<Response> => {
    const path = c.req.path;
    if (path.startsWith("/api/")) return c.notFound();
    const rel = safeDecode(path.slice(1));
    if (
      rel &&
      rel !== "index.html" &&
      !isPrecompressed(rel) &&
      !isAbsolute(rel) &&
      !rel.split(/[\\/]/).includes("..")
    ) {
      const res = await fileResponse(c, lookupFor(rel), Bun.file(rel).type, cacheFor(path));
      if (res) return res;
    }
    if (path.startsWith("/assets/")) return c.notFound();
    return (
      (await fileResponse(c, lookupFor("index.html"), "text/html; charset=utf-8", REVALIDATE)) ??
      c.notFound()
    );
  };
}

/** `decodeURIComponent` that returns null instead of throwing on a malformed path. */
function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}
