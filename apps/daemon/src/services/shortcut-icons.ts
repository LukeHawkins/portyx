import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { boundedFetch } from "./bounded-fetch";
import { createMutex, type Mutex } from "./mutex";
import { extractIcon, extractTitle } from "./port-probe";

/**
 * Best-effort title + favicon resolution for URL shortcuts, cached to disk so a
 * shortcut's page is fetched at most once (PLAN.md Phase 5). Mirrors the
 * `WallpaperStore` pattern: cheap shell-out/network on a miss, content addressed
 * under `~/Library/Caches/portyx/shortcuts`, then served same-origin by the
 * daemon. The favicon bytes are stored locally (rather than pointing the browser
 * at a remote URL) so icons load fast, reliably, and don't leak the dashboard's
 * existence to every shortcut's host on each new tab.
 */

/** How long to wait on the page / favicon fetch before giving up (ms). */
const FETCH_TIMEOUT_MS = 2500;

/** Map a favicon response content-type to a file extension for the cached copy. */
const EXT_BY_TYPE: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "image/webp": "webp",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};

/** A cached favicon's on-disk descriptor. The file itself is `<hash>.<ext>`. */
interface IconDescriptor {
  ext: string;
  contentType: string;
}

/** One URL's persisted metadata. An entry existing at all means "already fetched". */
interface IndexEntry {
  title?: string;
  icon?: IconDescriptor;
}

/** The resolved metadata the monitor folds into a `ShortcutView`. */
export interface ResolvedMeta {
  /** The fetched page `<title>`, when the URL served HTML with one. */
  title?: string;
  /** Hash naming the cached favicon (the URL's hash), when one was cached. */
  iconHash?: string;
}

/**
 * Where shortcut metadata is cached. Overridable via PORTYX_CACHE_DIR (used by
 * tests and the visual-check harness); lives under `~/Library/Caches` so it's
 * disposable, not user data. A `shortcuts` subdir keeps it clear of the wallpaper
 * cache, which shares the same env override.
 */
export function defaultShortcutCacheDir(): string {
  const base = process.env.PORTYX_CACHE_DIR;
  return base
    ? join(base, "shortcuts")
    : join(homedir(), "Library", "Caches", "portyx", "shortcuts");
}

/**
 * Disk-backed cache of shortcut title + favicon. Construction is inert; the index
 * is read lazily on first use and held in memory thereafter. `fetchImpl` is
 * injectable so tests exercise the cache without real network.
 */
export class ShortcutIcons {
  private readonly cacheDir: string;
  private readonly fetchImpl: typeof fetch;
  private readonly indexFile: string;
  // The in-memory index, loaded once via a cached promise so concurrent callers
  // share a single read (and a single object) — without this, two simultaneous
  // first-time loads each readFile the (still-absent) file and one would later
  // overwrite the other's already-persisted entries with a fresh `{}`.
  private indexLoad: Promise<Record<string, IndexEntry>> | null = null;
  // Serializes index commits so two concurrent `ensure()` calls can't lost-update
  // each other's entry (mirrors ConfigStore's write serialization).
  private readonly mutate: Mutex = createMutex();

  constructor(cacheDir: string = defaultShortcutCacheDir(), fetchImpl: typeof fetch = fetch) {
    this.cacheDir = cacheDir;
    this.fetchImpl = fetchImpl;
    this.indexFile = join(cacheDir, "index.json");
  }

  /** sha1 of the URL — names both the index key and the cached favicon file. */
  private hashOf(url: string): string {
    return createHash("sha1").update(url).digest("hex");
  }

  /**
   * Load the on-disk index once, falling back to empty if absent/corrupt. The
   * load promise is cached so concurrent callers share one read and one object.
   */
  private loadIndex(): Promise<Record<string, IndexEntry>> {
    if (!this.indexLoad) {
      this.indexLoad = (async () => {
        try {
          return JSON.parse(await readFile(this.indexFile, "utf8")) as Record<string, IndexEntry>;
        } catch {
          return {};
        }
      })();
    }
    return this.indexLoad;
  }

  /** Atomically persist the index (temp file + rename, like ConfigStore/WallpaperStore). */
  private async persist(index: Record<string, IndexEntry>): Promise<void> {
    await mkdir(this.cacheDir, { recursive: true });
    const tmp = `${this.indexFile}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await writeFile(tmp, JSON.stringify(index), "utf8");
    await rename(tmp, this.indexFile);
  }

  private metaFrom(url: string, entry: IndexEntry | undefined): ResolvedMeta {
    if (!entry) return {};
    const meta: ResolvedMeta = {};
    if (entry.title) meta.title = entry.title;
    if (entry.icon) meta.iconHash = this.hashOf(url);
    return meta;
  }

  /** The cached metadata for `url` without fetching — the instant-paint path. */
  async resolve(url: string): Promise<ResolvedMeta> {
    const index = await this.loadIndex();
    return this.metaFrom(url, index[this.hashOf(url)]);
  }

  /** Whether `url` has been fetched before (so the monitor skips re-fetching it). */
  async has(url: string): Promise<boolean> {
    const index = await this.loadIndex();
    return this.hashOf(url) in index;
  }

  /**
   * Return cached metadata for `url`, fetching + caching it on a miss. A failed or
   * empty fetch still records an entry, so a dead URL is fetched at most once.
   */
  async ensure(url: string): Promise<ResolvedMeta> {
    const hash = this.hashOf(url);
    const index = await this.loadIndex();
    if (hash in index) return this.metaFrom(url, index[hash]);
    // Fetch outside the lock (network is slow); commit the index write under it so
    // two concurrent ensures can't read-modify-write away each other's entry.
    const entry = await this.fetchAndCache(url, hash);
    return this.mutate(async () => {
      const idx = await this.loadIndex();
      idx[hash] = entry;
      await this.persist(idx);
      return this.metaFrom(url, idx[hash]);
    });
  }

  /** Resolve a cached favicon to a servable path + content-type, or null. */
  async iconFile(hash: string): Promise<{ path: string; contentType: string } | null> {
    const index = await this.loadIndex();
    const icon = index[hash]?.icon;
    if (!icon) return null;
    const path = join(this.cacheDir, `${hash}.${icon.ext}`);
    try {
      const s = await stat(path);
      if (s.isFile() && s.size > 0) return { path, contentType: icon.contentType };
    } catch {
      // File vanished from the cache — treat as no icon.
    }
    return null;
  }

  /** Fetch a URL's page (title + favicon link), download the favicon, cache both. */
  private async fetchAndCache(url: string, hash: string): Promise<IndexEntry> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      // Bounded redirects (cross-origin allowed — user-added URLs legitimately
      // redirect http→https / apex→www), so a redirect loop can't hang the fetch.
      const res = await boundedFetch(this.fetchImpl, url, { signal: controller.signal });
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("text/html")) {
        await res.body?.cancel();
        return {};
      }
      const html = await res.text();
      const entry: IndexEntry = {};
      const title = extractTitle(html);
      if (title) entry.title = title;
      const icon = await this.cacheIcon(extractIcon(html, res.url || url), hash, controller.signal);
      if (icon) entry.icon = icon;
      return entry;
    } catch {
      // Network error / abort / bad URL → cache an empty entry, never throw.
      return {};
    } finally {
      clearTimeout(timer);
    }
  }

  /** Download a favicon and write it to the cache; returns its descriptor or null. */
  private async cacheIcon(
    iconUrl: string,
    hash: string,
    signal: AbortSignal,
  ): Promise<IconDescriptor | null> {
    try {
      const res = await boundedFetch(this.fetchImpl, iconUrl, { signal });
      const contentType = (res.headers.get("content-type") ?? "").split(";")[0].trim();
      if (!res.ok || !contentType.startsWith("image/")) {
        await res.body?.cancel();
        return null;
      }
      const ext = EXT_BY_TYPE[contentType] ?? "ico";
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.byteLength === 0) return null;
      await mkdir(this.cacheDir, { recursive: true });
      const path = join(this.cacheDir, `${hash}.${ext}`);
      const tmp = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
      await writeFile(tmp, bytes);
      await rename(tmp, path);
      return { ext, contentType };
    } catch {
      return null;
    }
  }
}
