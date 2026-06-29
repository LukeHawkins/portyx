import { createHash } from "node:crypto";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, join } from "node:path";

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

/** Source directory the daemon reads wallpapers from, or null if unconfigured. */
export function defaultWallpapersDir(): string | null {
  return process.env.WALLPAPERS_DIR ?? null;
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
}

/**
 * Reads the wallpaper directory and serves downscaled, web-optimised copies.
 * Downscaling shells out to macOS `sips` (no extra dependency, consistent with
 * the daemon's other native shell-outs). Results are cached on disk keyed by the
 * source's identity, so a wallpaper is only ever processed once until it changes.
 */
export class WallpaperStore {
  private readonly sourceDir: string | null;
  private readonly cacheDir: string;

  constructor(
    sourceDir: string | null = defaultWallpapersDir(),
    cacheDir = defaultWallpaperCacheDir(),
  ) {
    this.sourceDir = sourceDir;
    this.cacheDir = cacheDir;
  }

  /** List supported image files at the top level of the source dir (sorted). */
  async list(): Promise<string[]> {
    if (!this.sourceDir) return [];
    try {
      const entries = await readdir(this.sourceDir, { withFileTypes: true });
      return entries
        .filter((e) => e.isFile() && SUPPORTED.has(extname(e.name).toLowerCase()))
        .map((e) => e.name)
        .sort((a, b) => a.localeCompare(b));
    } catch {
      // Missing or unreadable dir → no wallpapers, not a crash.
      return [];
    }
  }

  /**
   * Resolve an untrusted filename to an absolute source path inside the source
   * dir, or null if it's unsafe/unsupported. The `basename` equality check
   * rejects any path component (`../`, nested dirs), so the name can never escape.
   */
  private resolveSource(name: string): string | null {
    if (!this.sourceDir) return null;
    if (name === "" || name !== basename(name)) return null;
    if (!SUPPORTED.has(extname(name).toLowerCase())) return null;
    return join(this.sourceDir, name);
  }

  /**
   * Return a cached, downscaled JPEG for `name`, generating it on first request.
   * Returns null if the name is unsafe or the source file doesn't exist.
   */
  async optimised(name: string): Promise<OptimisedWallpaper | null> {
    const src = this.resolveSource(name);
    if (!src) return null;

    let srcStat: Awaited<ReturnType<typeof stat>>;
    try {
      srcStat = await stat(src);
    } catch {
      return null;
    }
    if (!srcStat.isFile()) return null;

    // Key on identity (name + mtime + size + target): a re-saved source busts it.
    const key = createHash("sha1")
      .update(`${name}:${srcStat.mtimeMs}:${srcStat.size}:${MAX_EDGE}:${JPEG_QUALITY}`)
      .digest("hex");
    const out = join(this.cacheDir, `${key}.jpg`);

    try {
      const cached = await stat(out);
      if (cached.isFile() && cached.size > 0) return { path: out, contentType: "image/jpeg" };
    } catch {
      // Not cached yet — fall through and generate it.
    }

    await mkdir(this.cacheDir, { recursive: true });
    await downscale(src, out);
    return { path: out, contentType: "image/jpeg" };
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
