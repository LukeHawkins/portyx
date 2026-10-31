import { createHash } from "node:crypto";
import { mkdir, readdir, realpath, rename, rm, stat } from "node:fs/promises";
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

/**
 * Reads the wallpaper directory and serves downscaled, web-optimised copies.
 * Downscaling shells out to macOS `sips` (no extra dependency, consistent with
 * the daemon's other native shell-outs). Results are cached on disk keyed by the
 * source's identity, so a wallpaper is only ever processed once until it changes.
 */
export class WallpaperStore {
  private readonly source: WallpaperDirSource;
  private readonly cacheDir: string;

  constructor(
    source: WallpaperDirSource = defaultWallpapersDir,
    cacheDir = defaultWallpaperCacheDir(),
  ) {
    this.source = source;
    this.cacheDir = cacheDir;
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
      const wallpapers = entries
        .filter((e) => e.isFile() && SUPPORTED.has(extname(e.name).toLowerCase()))
        .map((e) => e.name)
        .sort((a, b) => a.localeCompare(b));
      return { dir, wallpapers, error: null };
    } catch (err) {
      return { dir, wallpapers: [], error: classifyDirError(err) };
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
    const key = createHash("sha1")
      .update(`${src}:${srcStat.mtimeMs}:${srcStat.size}:${MAX_EDGE}:${JPEG_QUALITY}`)
      .digest("hex");
    const out = join(this.cacheDir, `${key}.jpg`);

    try {
      const cached = await stat(out);
      if (cached.isFile() && cached.size > 0)
        return { path: out, contentType: "image/jpeg", etag: `"${key}"` };
    } catch {
      // Not cached yet — fall through and generate it.
    }

    await mkdir(this.cacheDir, { recursive: true });
    await downscale(src, out);
    return { path: out, contentType: "image/jpeg", etag: `"${key}"` };
  }
}

/**
 * Downscale `src` to `out` as a JPEG via macOS `sips`. Throws on failure.
 * Writes to a unique temp file and renames into place (atomic, like ConfigStore):
 * a crash mid-`sips` never leaves a truncated JPEG in the cache, and concurrent
 * requests for the same wallpaper can't clobber each other's output.
 */
async function downscale(src: string, out: string): Promise<void> {
  const tmp = `${out}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  const proc = Bun.spawn(
    [
      "sips",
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
  const code = await proc.exited;
  if (code !== 0) {
    const stderr = await new Response(proc.stderr).text();
    await rm(tmp, { force: true });
    throw new Error(`sips failed (exit ${code}): ${stderr.trim()}`);
  }
  await rename(tmp, out);
}
