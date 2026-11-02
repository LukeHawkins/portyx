import { createHash } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  boundedFetch,
  type HostResolver,
  readBodyCapped,
  readHtmlCapped,
  resolvesPublic,
} from "./bounded-fetch";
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

/** Max favicon body cached (512 KB). */
const ICON_MAX_BYTES = 512 * 1024;

/**
 * The only favicon content-types ever cached or served, mapped to the cached file
 * extension. SVG is deliberately absent: an SVG served from the daemon's origin can
 * run script (stored XSS), so it is never cached and an old cached one is ignored.
 */
const EXT_BY_TYPE: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};

/** Cache folder mode (owner only) and cached file mode. */
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

/** What `prune` / `warmBatch` need to know about the live shortcuts. */
export interface IconTargets {
  /** URL-shortcut targets whose title + favicon should be cached. */
  pageUrls: string[];
  /** User `iconUrl` overrides; `trustedOrigin` is the shortcut's own origin, if a URL shortcut. */
  overrides: { iconUrl: string; trustedOrigin?: string }[];
  /**
   * Page URLs and `iconUrl`s (members of the lists above) that were NOT created by the
   * owner through the API: they came from an import, a restore or a `config.json` edit.
   * They are fetched only when every hop resolves to a public address. A loopback or
   * private one is skipped (kept as live, never fetched, no index entry), so a hostile
   * config cannot make the daemon probe the LAN (blind SSRF).
   */
  publicOnly?: Set<string>;
}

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
  // Serializes whole `warmBatch` runs: an older batch (stale `live` set) must never prune
  // the entries a newer batch just fetched.
  private readonly warmLock: Mutex = createMutex();

  private readonly resolveHost: HostResolver | undefined;

  constructor(
    cacheDir: string = defaultShortcutCacheDir(),
    fetchImpl: typeof fetch = fetch,
    resolveHost?: HostResolver,
  ) {
    this.cacheDir = cacheDir;
    this.fetchImpl = fetchImpl;
    this.resolveHost = resolveHost;
    this.indexFile = join(cacheDir, "index.json");
  }

  /** sha1 of the URL — names both the index key and the cached favicon file. */
  private hashOf(url: string): string {
    return createHash("sha1").update(url).digest("hex");
  }

  /** Index key for a user `iconUrl` override (prefixed so it never collides with a page URL). */
  private overrideHash(iconUrl: string): string {
    return this.hashOf(`icon:${iconUrl}`);
  }

  /** Create the cache folder (mode 0700, tightened even if it already existed). */
  private async ensureDir(): Promise<void> {
    await mkdir(this.cacheDir, { recursive: true, mode: DIR_MODE });
    await chmod(this.cacheDir, DIR_MODE);
  }

  /**
   * Load the on-disk index once, falling back to empty if absent/corrupt. The
   * load promise is cached so concurrent callers share one read and one object.
   */
  private loadIndex(): Promise<Record<string, IndexEntry>> {
    if (!this.indexLoad) {
      this.indexLoad = (async () => {
        let index: Record<string, IndexEntry>;
        try {
          index = JSON.parse(await readFile(this.indexFile, "utf8")) as Record<string, IndexEntry>;
        } catch {
          return {};
        }
        // Entries cached before SVG was refused point at a type `iconFile` never serves
        // (always 404). Drop them so the next warm refetches and takes a safe icon.
        for (const [hash, entry] of Object.entries(index)) {
          const icon = entry?.icon;
          if (icon && EXT_BY_TYPE[icon.contentType] !== icon.ext) {
            delete index[hash];
            void rm(join(this.cacheDir, `${hash}.${icon.ext}`), { force: true }).catch(() => {});
          }
        }
        return index;
      })();
    }
    return this.indexLoad;
  }

  /** Atomically persist the index (temp file + rename, like ConfigStore/WallpaperStore). */
  private async persist(index: Record<string, IndexEntry>): Promise<void> {
    await this.ensureDir();
    const tmp = `${this.indexFile}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await writeFile(tmp, JSON.stringify(index), { encoding: "utf8", mode: FILE_MODE });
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

  /** Cached favicon hash for a user `iconUrl` override, without fetching. */
  async resolveOverride(iconUrl: string): Promise<string | undefined> {
    const index = await this.loadIndex();
    const hash = this.overrideHash(iconUrl);
    return index[hash]?.icon ? hash : undefined;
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

  /**
   * Fetch and cache everything in `targets` not yet cached, prune entries (and files)
   * no live shortcut references, and write the index once for the whole batch.
   * Resolves true when the index changed.
   */
  warmBatch(targets: IconTargets): Promise<boolean> {
    return this.warmLock(() => this.runWarmBatch(targets));
  }

  private async runWarmBatch(targets: IconTargets): Promise<boolean> {
    const index = await this.loadIndex();
    const live = new Set<string>();
    const fetched: Record<string, IndexEntry> = {};
    for (const url of targets.pageUrls) {
      const hash = this.hashOf(url);
      live.add(hash);
      if (hash in index || hash in fetched) continue;
      const publicOnly = targets.publicOnly?.has(url) === true;
      if (publicOnly && !(await this.isPublic(url))) continue;
      fetched[hash] = await this.fetchAndCache(url, hash, publicOnly);
    }
    for (const o of targets.overrides) {
      const hash = this.overrideHash(o.iconUrl);
      live.add(hash);
      if (hash in index || hash in fetched) continue;
      const publicOnly = targets.publicOnly?.has(o.iconUrl) === true;
      if (publicOnly && !(await this.isPublic(o.iconUrl))) continue;
      const icon = await this.cacheIcon(
        o.iconUrl,
        hash,
        AbortSignal.timeout(FETCH_TIMEOUT_MS),
        publicOnly ? undefined : o.trustedOrigin,
      );
      fetched[hash] = icon ? { icon } : {};
    }
    return this.mutate(async () => {
      const idx = await this.loadIndex();
      let changed = false;
      for (const [hash, entry] of Object.entries(fetched)) {
        idx[hash] = entry;
        changed = true;
      }
      for (const hash of Object.keys(idx)) {
        if (live.has(hash)) continue;
        const ext = idx[hash]?.icon?.ext;
        delete idx[hash];
        changed = true;
        if (ext) await rm(join(this.cacheDir, `${hash}.${ext}`), { force: true });
      }
      if (changed) await this.persist(idx);
      return changed;
    });
  }

  /**
   * Resolve a cached favicon to a servable path + allow-listed content-type, or
   * null. An entry whose type is not on the allow-list (e.g. a pre-fix cached SVG)
   * counts as missing; the stored header value is never trusted.
   */
  async iconFile(hash: string): Promise<{ path: string; contentType: string } | null> {
    const index = await this.loadIndex();
    const icon = index[hash]?.icon;
    if (!icon || EXT_BY_TYPE[icon.contentType] !== icon.ext) return null;
    const path = join(this.cacheDir, `${hash}.${icon.ext}`);
    try {
      const s = await stat(path);
      if (s.isFile() && s.size > 0) return { path, contentType: icon.contentType };
    } catch {
      // File vanished from the cache: treat as no icon.
    }
    return null;
  }

  /** Whether `url` is http(s) and resolves only to public addresses. */
  private async isPublic(url: string): Promise<boolean> {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
      return await resolvesPublic(parsed, this.resolveHost);
    } catch {
      return false;
    }
  }

  /**
   * Fetch a URL's page (title + favicon link), download the favicon, cache both.
   * `publicOnly` removes the trust in the page's own origin: every hop, the first
   * included, must resolve to a public address.
   */
  private async fetchAndCache(url: string, hash: string, publicOnly = false): Promise<IndexEntry> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      // Bounded redirects (cross-origin allowed — user-added URLs legitimately
      // redirect http→https / apex→www), so a redirect loop can't hang the fetch.
      const res = await boundedFetch(
        this.fetchImpl,
        url,
        { signal: controller.signal },
        { resolveHost: this.resolveHost, ...(publicOnly ? { trustedOrigin: "" } : {}) },
      );
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("text/html")) {
        await res.body?.cancel();
        return {};
      }
      const html = await readHtmlCapped(res);
      const entry: IndexEntry = {};
      const title = extractTitle(html);
      if (title) entry.title = title;
      const icon = await this.cacheIcon(
        extractIcon(html, res.url || url),
        hash,
        controller.signal,
        publicOnly ? undefined : new URL(url).origin,
      );
      if (icon) entry.icon = icon;
      return entry;
    } catch {
      // Network error / abort / bad URL → cache an empty entry, never throw.
      return {};
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Download a favicon and write it to the cache; returns its descriptor or null.
   * An icon on an origin other than `trustedOrigin` must resolve to public addresses.
   * The body is capped at 512 KB and the type must be on the allow-list (no SVG).
   */
  private async cacheIcon(
    iconUrl: string,
    hash: string,
    signal: AbortSignal,
    trustedOrigin?: string,
  ): Promise<IconDescriptor | null> {
    try {
      const res = await boundedFetch(
        this.fetchImpl,
        iconUrl,
        { signal },
        // `trustedOrigin: ""` matches no origin, so every host gets the public check.
        { trustedOrigin: trustedOrigin ?? "", resolveHost: this.resolveHost },
      );
      const contentType = (res.headers.get("content-type") ?? "")
        .split(";")[0]
        .trim()
        .toLowerCase();
      const ext = EXT_BY_TYPE[contentType];
      const declared = Number(res.headers.get("content-length") ?? 0);
      if (!res.ok || !ext || declared > ICON_MAX_BYTES) {
        await res.body?.cancel();
        return null;
      }
      const { bytes, truncated } = await readBodyCapped(res, ICON_MAX_BYTES);
      if (truncated || bytes.byteLength === 0) return null;
      await this.ensureDir();
      const path = join(this.cacheDir, `${hash}.${ext}`);
      const tmp = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
      await writeFile(tmp, bytes, { mode: FILE_MODE });
      await rename(tmp, path);
      return { ext, contentType };
    } catch {
      return null;
    }
  }
}
