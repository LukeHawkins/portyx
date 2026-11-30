import { createHash } from "node:crypto";
import { chmod, mkdir, readdir, realpath, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, join } from "node:path";
import type { WallpaperDirError, WallpaperListResponse } from "@shared";

/** Image extensions we'll serve. `sips` handles all of these on macOS. */
const SUPPORTED = new Set([".jpg", ".jpeg", ".png", ".webp", ".heic"]);

/**
 * Longest-edge target for the optimised copy. Source wallpapers run several MB;
 * a 2560px JPEG keeps a retina-crisp full-bleed image at a fraction of the bytes,
 * which is what protects the instant-paint goal (see PLAN.md Phase 3).
 */
const MAX_EDGE = 2560;

/** JPEG quality for the cached copy — high enough to be invisible behind glass. */
const JPEG_QUALITY = 80;

/**
 * The effective wallpapers folder: the user's setting, else env WALLPAPERS_DIR
 * (an install-time fallback), else none. Empty strings count as unset.
 */
export function effectiveWallpapersDir(settingsDir: string | null | undefined): string | null {
  return settingsDir || process.env.WALLPAPERS_DIR || null;
}

/** Source of the folder, read on every call so a settings change needs no restart. */
export type WallpaperDirSource = string | null | (() => string | null | Promise<string | null>);

/** Source directory the daemon reads wallpapers from, or null if unconfigured. */
export function defaultWallpapersDir(): string | null {
  return effectiveWallpapersDir(null);
}

function classifyDirError(err: unknown): WallpaperDirError {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  if (code === "ENOENT") return "not_found";
  if (code === "ENOTDIR") return "not_a_directory";
  return "unreadable";
}

/**
 * Where optimised copies are cached. Overridable via PORTYX_CACHE_DIR (used by
 * tests). Lives under `~/Library/Caches` so it's disposable, not user data.
 */
export function defaultWallpaperCacheDir(): string {
  return (
    process.env.PORTYX_CACHE_DIR ?? join(homedir(), "Library", "Caches", "portyx", "wallpapers")
  );
}

/** An optimised copy ready to serve. */
export interface OptimisedWallpaper {
  /** Absolute path to the cached, downscaled JPEG. */
  path: string;
  contentType: string;
  /** Strong ETag from the source's real path, mtime and size. Differs per folder. */
  etag: string;
}

/** Absolute path of macOS `sips`: a bare name would resolve through the daemon's PATH. */
export { SIPS_BIN } from "./macos-tools";

import { SIPS_BIN } from "./macos-tools";

/** Kill a conversion that runs longer than this. */
const SIPS_TIMEOUT_MS = 30_000;

/** Cache key: the source's identity (path + mtime + size) and the output settings. */
function cacheKey(src: string, srcStat: { mtimeMs: number; size: number }): string {
  return createHash("sha1")
    .update(`${src}:${srcStat.mtimeMs}:${srcStat.size}:${MAX_EDGE}:${JPEG_QUALITY}`)
    .digest("hex");
}

/**
 * Reads the wallpaper directory and serves downscaled, web-optimised copies.
 * Downscaling shells out to macOS `sips` (no extra dependency, consistent with
 * the daemon's other native shell-outs). Results are cached on disk keyed by the
 * source's identity, so a wallpaper is only ever processed once until it changes.
 */
export class WallpaperStore {
  private readonly source: WallpaperDirSource;
  private readonly cacheDir: string;
  /** In-flight conversions by cache key, so parallel requests share one `sips`. */
  private readonly inflight = new Map<string, Promise<void>>();

  private readonly sipsBin: string;
  private readonly sipsTimeoutMs: number;

  constructor(
    source: WallpaperDirSource = defaultWallpapersDir,
    cacheDir = defaultWallpaperCacheDir(),
    options: { sipsBin?: string; sipsTimeoutMs?: number } = {},
  ) {
    this.source = source;
    this.cacheDir = cacheDir;
    this.sipsBin = options.sipsBin ?? SIPS_BIN;
    this.sipsTimeoutMs = options.sipsTimeoutMs ?? SIPS_TIMEOUT_MS;
  }

  /**
   * Delete optimised copies that no file in the current listing maps to. Called after
   * each new conversion, so the cache holds at most one copy per current wallpaper.
   * Best-effort: a failure here never fails the request.
   */
  async prune(dir: string): Promise<void> {
    try {
      const keep = new Set<string>();
      const realDir = await realpath(dir);
      const names = (await this.listing()).wallpapers;
      for (const name of names) {
        try {
          const src = join(realDir, name);
          const real = await realpath(src);
          if (dirname(real) !== realDir) continue;
          keep.add(`${cacheKey(real, await stat(real))}.jpg`);
        } catch {
          // Unreadable entry: it keeps nothing alive.
        }
      }
      for (const file of await readdir(this.cacheDir)) {
        // Only touch our own files (`<sha1>.jpg`, and stale `.tmp` leftovers).
        if (!/^[0-9a-f]{40}\.jpg(\..+\.tmp)?$/.test(file)) continue;
        if (!keep.has(file) && !this.isLive(file))
          await rm(join(this.cacheDir, file), { force: true });
      }
    } catch {
      // Best-effort.
    }
  }

  /** True when `file` is the output (or temp output) of a conversion still running. */
  private isLive(file: string): boolean {
    for (const key of this.inflight.keys()) if (file.startsWith(key)) return true;
    return false;
  }

  private async currentDir(): Promise<string | null> {
    return typeof this.source === "function" ? await this.source() : this.source;
  }

  /** The effective folder, its image files (sorted), and why it can't be listed (if so). */
  async listing(): Promise<WallpaperListResponse> {
    const dir = await this.currentDir();
    if (!dir) return { dir: null, wallpapers: [], error: null };
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      // Listing and serving agree on symlinks: a link is listed (and served) only when its
      // real target is a supported image file directly inside the folder's real path.
      const realDir = entries.some((e) => e.isSymbolicLink()) ? await realpath(dir) : dir;
      const names: string[] = [];
      for (const e of entries) {
        if (!SUPPORTED.has(extname(e.name).toLowerCase())) continue;
        if (e.isFile()) names.push(e.name);
        else if (e.isSymbolicLink() && (await this.linksInside(realDir, join(dir, e.name)))) {
          names.push(e.name);
        }
      }
      const wallpapers = names.sort((a, b) => a.localeCompare(b));
      return { dir, wallpapers, error: null };
    } catch (err) {
      return { dir, wallpapers: [], error: classifyDirError(err) };
    }
  }

  /** True when the symlink `path` resolves to a supported file directly inside `realDir`. */
  private async linksInside(realDir: string, path: string): Promise<boolean> {
    try {
      const real = await realpath(path);
      if (dirname(real) !== realDir || !SUPPORTED.has(extname(real).toLowerCase())) return false;
      return (await stat(real)).isFile();
    } catch {
      return false; // Dangling or unreadable link.
    }
  }

  /** List supported image files at the top level of the source dir (sorted). */
  async list(): Promise<string[]> {
    return (await this.listing()).wallpapers;
  }

  /**
   * Resolve an untrusted filename to an absolute source path directly inside
   * `dir`, or null if it's unsafe/unsupported. The `basename` equality check
   * rejects any path component (`../`, nested dirs, absolute paths); NUL bytes
   * are rejected too. Symlinks are checked later against the real path.
   */
  private resolveSource(dir: string, name: string): string | null {
    if (name === "" || name !== basename(name) || name.includes("\0")) return null;
    if (name === "." || name === "..") return null;
    if (!SUPPORTED.has(extname(name).toLowerCase())) return null;
    return join(dir, name);
  }

  /**
   * Return a cached, downscaled JPEG for `name`, generating it on first request.
   * Returns null if the name is unsafe or the source file doesn't exist.
   */
  async optimised(name: string): Promise<OptimisedWallpaper | null> {
    const dir = await this.currentDir();
    if (!dir) return null;
    const lexical = this.resolveSource(dir, name);
    if (!lexical) return null;

    // A symlink inside the folder may point anywhere. Serve it only if its real
    // path is still directly inside the folder's real path.
    let src: string;
    let srcStat: Awaited<ReturnType<typeof stat>>;
    try {
      const realDir = await realpath(dir);
      src = await realpath(lexical);
      if (dirname(src) !== realDir || !SUPPORTED.has(extname(src).toLowerCase())) return null;
      srcStat = await stat(src);
    } catch {
      return null;
    }
    if (!srcStat.isFile()) return null;

    // Key on identity (name + mtime + size + target): a re-saved source busts it.
    const key = cacheKey(src, srcStat);
    const out = join(this.cacheDir, `${key}.jpg`);

    try {
      const cached = await stat(out);
      if (cached.isFile() && cached.size > 0)
        return { path: out, contentType: "image/jpeg", etag: `"${key}"` };
    } catch {
      // Not cached yet — fall through and generate it.
    }

    await mkdir(this.cacheDir, { recursive: true, mode: 0o700 });
    // `mkdir` leaves an existing folder alone, so tighten one made by an older version.
    await chmod(this.cacheDir, 0o700).catch(() => {});
    let job = this.inflight.get(key);
    if (!job) {
      job = downscale(src, out, this.sipsBin, this.sipsTimeoutMs)
        .then(() => this.prune(dir))
        .finally(() => this.inflight.delete(key));
      this.inflight.set(key, job);
    }
    await job;
    return { path: out, contentType: "image/jpeg", etag: `"${key}"` };
  }
}

/**
 * Downscale `src` to `out` as a JPEG via macOS `sips`. Throws on failure.
 * Writes to a unique temp file and renames into place (atomic, like ConfigStore):
 * a crash mid-`sips` never leaves a truncated JPEG in the cache, and concurrent
 * requests for the same wallpaper can't clobber each other's output.
 */
async function downscale(
  src: string,
  out: string,
  sipsBin: string,
  timeoutMs: number,
): Promise<void> {
  const tmp = `${out}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  const proc = Bun.spawn(
    [
      sipsBin,
      "-Z",
      String(MAX_EDGE),
      "--setProperty",
      "format",
      "jpeg",
      "--setProperty",
      "formatOptions",
      String(JPEG_QUALITY),
      src,
      "--out",
      tmp,
    ],
    { stdout: "ignore", stderr: "pipe" },
  );
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    proc.kill();
  }, timeoutMs);
  const code = await proc.exited.finally(() => clearTimeout(timer));
  if (timedOut) {
    await rm(tmp, { force: true });
    throw new Error(`sips timed out after ${timeoutMs}ms`);
  }
  if (code !== 0) {
    const stderr = await new Response(proc.stderr).text();
    await rm(tmp, { force: true });
    throw new Error(`sips failed (exit ${code}): ${stderr.trim()}`);
  }
  await rename(tmp, out);
}
