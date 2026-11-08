import { type FSWatcher, watch } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import {
  WIDGET_FRAME_PATH,
  WIDGET_ID_PATTERN,
  WIDGETS_DIR,
  WIDGETS_MAX,
  type WidgetInfo,
  type WidgetManifest,
  type WidgetsResponse,
} from "@shared";
import { DirWatch } from "./dir-watch";
import { createMutex, type Mutex } from "./mutex";
import { defaultRiceDir } from "./theme-service";
import { type CompileCacheEntry, compileWidgetDir } from "./widget-compiler";
import { frameVersion } from "./widget-frame";
import type { WidgetLookup } from "./widget-lookup";
import type { RuntimeLoader } from "./widget-runtime";

/**
 * Quiet time after the last file event before a reload (ms). An AI saves a file about every
 * 100 ms, so a shorter time rebuilds on almost every save.
 */
export const WIDGET_DEBOUNCE_MS = 300;

/** The longest a reload waits while file events keep coming (ms). */
export const WIDGET_MAX_WAIT_MS = 1000;

/** The wait before the recursive watcher is tried again after it failed (ms). */
export const WIDGET_WATCH_RETRY_MS = 5000;

export interface WidgetStoreOptions {
  /** The rice folder. Defaults to `PORTYX_RICE_DIR`, else `~/.config/portyx/`. Never created. */
  dir?: string;
  /** Quiet time after the last file event before a reload (ms). Default WIDGET_DEBOUNCE_MS. */
  debounceMs?: number;
  /** Longest wait for a reload while events keep coming (ms). Default WIDGET_MAX_WAIT_MS. */
  maxWaitMs?: number;
  /** Test seam: the file watch function. Default `fs.watch`. */
  watchFn?: typeof watch;
  /** The wait before a failed recursive watcher is tried again (ms). Default 5000. */
  watchRetryMs?: number;
  /** The ids the user switched off (`settings.disabledWidgets`). Read on every reload. */
  disabled?: () => readonly string[] | Promise<readonly string[]>;
  /**
   * The frame runtime loader. When the runtime is missing, every widget that would load shows
   * that reason as its `error`. Without it, the store does not check.
   */
  runtime?: RuntimeLoader;
  /**
   * Widgets are turned off: nothing is scanned, compiled, watched or served. Default: read
   * `PORTYX_WIDGETS` (see `widgetsOff`).
   */
  off?: boolean;
}

/** One scanned widget folder, before the on/off state is added. */
export interface ScannedWidget {
  id: string;
  manifest: WidgetManifest | null;
  js: string | null;
  hash: string | null;
  error: string | null;
  /** The content hash that keys the compile cache; set for a success and for a compile error. */
  cacheKey: string | null;
}

/** True when `PORTYX_WIDGETS` is `off`, `0` or `false` (case-insensitive): no widget loads. */
export function widgetsOff(env: Record<string, string | undefined> = process.env): boolean {
  const value = env.PORTYX_WIDGETS?.trim().toLowerCase();
  return value === "off" || value === "0" || value === "false";
}

/** The error of a folder whose name is not a valid widget id. */
export const BAD_FOLDER_NAME_ERROR =
  "not loaded, a widget folder name must be lowercase letters, digits and dashes, starting with a letter";

const capError = `more than ${WIDGETS_MAX} widgets: this one is not loaded`;

/** What a partial scan reuses: only the folders in `only` are read and compiled again. */
export interface PartialScan {
  only: ReadonlySet<string>;
  previous: readonly ScannedWidget[];
}

/**
 * Scan `<rice>/widgets/` and compile every widget folder whose name is a valid id. A folder with
 * another name is listed with an error and nothing is read from it. Hidden folders and plain
 * files are ignored. At most `WIDGETS_MAX` widgets load; extra folders are listed with an error.
 * A missing folder means no widgets. Results are sorted by id. With `partial`, only the folders
 * in `partial.only` are compiled again; the others keep their earlier result.
 */
export async function scanWidgets(
  riceDir: string,
  cache: Map<string, CompileCacheEntry> = new Map(),
  partial?: PartialScan,
): Promise<ScannedWidget[]> {
  const widgetsDir = join(riceDir, WIDGETS_DIR);
  let root: string;
  let names: string[];
  try {
    root = await realpath(riceDir);
    const real = await realpath(widgetsDir);
    // A widgets folder that is a link to somewhere else is not read.
    if (real !== join(root, WIDGETS_DIR)) return [];
    const entries = await readdir(widgetsDir, { withFileTypes: true });
    names = entries
      .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
      .map((entry) => entry.name)
      .filter((name) => !name.startsWith("."))
      .sort();
  } catch {
    return [];
  }
  const previous = new Map((partial?.previous ?? []).map((widget) => [widget.id, widget]));
  let loadIndex = 0;
  return Promise.all(
    names.map(async (id): Promise<ScannedWidget> => {
      if (!WIDGET_ID_PATTERN.test(id)) {
        return {
          id,
          manifest: null,
          js: null,
          hash: null,
          error: BAD_FOLDER_NAME_ERROR,
          cacheKey: null,
        };
      }
      const index = loadIndex++;
      if (index >= WIDGETS_MAX) {
        return { id, manifest: null, js: null, hash: null, error: capError, cacheKey: null };
      }
      const earlier = previous.get(id);
      if (partial && earlier && earlier.error !== capError && !partial.only.has(id)) return earlier;
      const compiled = await compileWidgetDir(join(widgetsDir, id), { root, cache });
      return { id, ...compiled };
    }),
  );
}

/**
 * The user's widgets. Scans `<rice>/widgets/`, compiles each tile (cached by content hash),
 * and serves the compiled widgets. One recursive watcher on the widgets folder, plus one on the
 * rice folder for the widgets folder itself appearing or vanishing, push a `widgets` event
 * (debounced) whenever the list changes. Inert until `start()`.
 */
export class WidgetStore implements WidgetLookup {
  private readonly rice: string;
  private readonly widgetsDir: string;
  private readonly debounceMs: number;
  private readonly maxWaitMs: number;
  private readonly watchFn: typeof watch;
  private readonly watchRetryMs: number;
  private readonly readDisabled: () => readonly string[] | Promise<readonly string[]>;
  private readonly runtime: RuntimeLoader | undefined;
  private readonly off: boolean;
  private runtimeProblem: string | null = null;
  // The version of the runtime the last check read. It is part of every frame `v`.
  private runtimeVersion = "";
  private readonly outer: DirWatch;
  private inner: FSWatcher | null = null;
  private innerIno: number | null = null;
  // The fallback when the recursive watcher cannot start: the widgets folder and each widget folder.
  private folderWatchers: FSWatcher[] = [];
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private firstEventAt = 0;
  // The widget folders that changed since the last reload, or null when the whole list is stale.
  private dirty: Set<string> | null = new Set();
  private running = false;
  private loaded = false;
  private scanned: ScannedWidget[] = [];
  private disabled = new Set<string>();
  private cache = new Map<string, CompileCacheEntry>();
  private last = "";
  private readonly listeners = new Set<(response: WidgetsResponse) => void>();
  // Reloads run one at a time, in call order, like the theme service.
  private readonly lock: Mutex = createMutex();

  constructor(options: WidgetStoreOptions) {
    this.rice = resolve(options.dir ?? defaultRiceDir());
    this.widgetsDir = join(this.rice, WIDGETS_DIR);
    this.debounceMs = options.debounceMs ?? WIDGET_DEBOUNCE_MS;
    this.maxWaitMs = options.maxWaitMs ?? WIDGET_MAX_WAIT_MS;
    this.watchFn = options.watchFn ?? watch;
    this.watchRetryMs = options.watchRetryMs ?? WIDGET_WATCH_RETRY_MS;
    this.readDisabled = options.disabled ?? (() => []);
    this.runtime = options.runtime;
    this.off = options.off ?? widgetsOff();
    this.outer = new DirWatch(this.rice, [WIDGETS_DIR], () => this.schedule(null));
  }

  /** True when widgets are turned off (`PORTYX_WIDGETS=off`): nothing is served, not even the runtime. */
  get isOff(): boolean {
    return this.off;
  }

  /** Absolute path of the rice folder. */
  get folder(): string {
    return this.rice;
  }

  /** Observe every change of the list (the app publishes it as a `widgets` event). */
  onChange(listener: (response: WidgetsResponse) => void): void {
    this.listeners.add(listener);
  }

  /** Load once, then watch. Idempotent. */
  start(): void {
    if (this.off) return;
    this.running = true;
    this.outer.start();
    void this.reload().catch(() => {});
  }

  /** Release the watchers and cancel a pending reload. */
  stop(): void {
    this.running = false;
    this.outer.stop();
    this.inner?.close();
    this.inner = null;
    this.innerIno = null;
    this.closeFolderWatchers();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  /** The current list, loading it first if nothing has loaded it yet. */
  async response(): Promise<WidgetsResponse> {
    if (this.off) return this.build();
    if (!this.loaded) await this.reload();
    await this.checkRuntime();
    return this.build();
  }

  /**
   * The compiled script of one widget for its frame, or undefined when the widget is unknown,
   * switched off or did not compile.
   */
  async frame(id: string): Promise<{ js: string; hash: string; title: string } | undefined> {
    if (this.off) return undefined;
    if (!this.loaded) await this.reload();
    const found = this.scanned.find((widget) => widget.id === id);
    if (!found || this.disabled.has(id)) return undefined;
    if (found.js === null || found.hash === null || found.manifest === null) return undefined;
    return { js: found.js, hash: found.hash, title: found.manifest.title };
  }

  /** Read the runtime state; a change shows in the next list. */
  private async checkRuntime(): Promise<void> {
    if (!this.runtime) return;
    const result = await this.runtime();
    this.runtimeProblem = "error" in result ? result.error : null;
    this.runtimeVersion = "error" in result ? "" : result.runtime.version;
  }

  /** One widget's manifest and on/off state (the fetch proxy reads this). Sync: reads the last scan. */
  get(id: string): { manifest: WidgetManifest | null; enabled: boolean } | undefined {
    if (this.off) return undefined;
    const found = this.scanned.find((widget) => widget.id === id);
    if (!found) return undefined;
    return { manifest: found.manifest, enabled: !this.disabled.has(id) };
  }

  /**
   * Scan the folder now; notify listeners when the list changed. Never rejects on I/O. With
   * `changed`, only those widget folders are read and compiled again (the file watcher passes the
   * folders it saw change); without it, every folder is.
   */
  reload(changed?: ReadonlySet<string>): Promise<void> {
    return this.lock(async () => {
      if (this.off) return;
      await this.armInner();
      await this.loadDisabled();
      await this.checkRuntime();
      const partial =
        changed && this.loaded ? { only: changed, previous: this.scanned } : undefined;
      const scanned = await scanWidgets(this.rice, this.cache, partial);
      // Keep only the compile results of the current files.
      const used = new Map<string, CompileCacheEntry>();
      for (const widget of scanned) {
        const entry = widget.cacheKey === null ? undefined : this.cache.get(widget.cacheKey);
        if (widget.cacheKey !== null && entry !== undefined) used.set(widget.cacheKey, entry);
      }
      this.cache = used;
      this.scanned = scanned;
      this.finish();
    });
  }

  /** Read `disabledWidgets` again (after a settings change); notify when an `enabled` flag changed. */
  refreshEnabled(): Promise<void> {
    return this.lock(async () => {
      if (this.off) return;
      await this.loadDisabled();
      this.finish();
    });
  }

  private async loadDisabled(): Promise<void> {
    try {
      this.disabled = new Set(await this.readDisabled());
    } catch {
      // Keep the last known list.
    }
  }

  private finish(): void {
    const first = !this.loaded;
    this.loaded = true;
    const response = this.build();
    const json = JSON.stringify(response);
    const changed = json !== this.last;
    this.last = json;
    if (changed && !first) for (const listener of this.listeners) listener(response);
  }

  private build(): WidgetsResponse {
    if (this.off) return { dir: this.widgetsDir, widgets: [], disabledBy: "PORTYX_WIDGETS" };
    // Two enabled widgets for one built-in tile: the first listed takes the place (the dashboard
    // does the same), and the second gets an error. It still shows in its slot.
    const replacedBy = new Map<string, string>();
    const widgets: WidgetInfo[] = this.scanned.map((widget) => {
      const enabled = !this.disabled.has(widget.id);
      const target = widget.manifest?.replaces;
      let error = widget.error;
      if (enabled && target) {
        const first = replacedBy.get(target);
        if (first === undefined) replacedBy.set(target, widget.id);
        else error ??= `${target} is already replaced by ${first}`;
      }
      return {
        id: widget.id,
        manifest: widget.manifest,
        enabled,
        // `v` covers the whole frame document: widget, title, runtime and template.
        frameUrl:
          widget.hash !== null
            ? `${WIDGET_FRAME_PATH(widget.id)}?v=${frameVersion(widget.hash, widget.manifest?.title ?? "", this.runtimeVersion)}`
            : null,
        // A widget that compiled still cannot show without the runtime: say why.
        error: error ?? (widget.hash !== null ? this.runtimeProblem : null),
      };
    });
    return { dir: this.widgetsDir, widgets };
  }

  /**
   * Plan a reload. `folder` is the widget folder that changed, or null when the whole list is
   * stale. The reload waits `debounceMs` after the last event, and never longer than `maxWaitMs`
   * after the first one.
   */
  private schedule(folder: string | null): void {
    if (folder === null) this.dirty = null;
    else this.dirty?.add(folder);
    const now = Date.now();
    if (this.timer) clearTimeout(this.timer);
    else this.firstEventAt = now;
    const wait = Math.max(0, Math.min(this.debounceMs, this.firstEventAt + this.maxWaitMs - now));
    this.timer = setTimeout(() => {
      this.timer = null;
      const changed = this.dirty;
      this.dirty = new Set();
      void this.reload(changed ?? undefined).catch(() => {});
    }, wait);
    this.timer.unref?.();
  }

  /** The widget folder an event names (`crypto/tile.tsx` gives `crypto`), or null for the folder itself. */
  private folderOf(filename: string | Buffer | null | undefined): string | null {
    if (filename === null || filename === undefined) return null;
    const first = String(filename).split("/")[0];
    return first ? first : null;
  }

  private closeFolderWatchers(): void {
    for (const watcher of this.folderWatchers) watcher.close();
    this.folderWatchers = [];
  }

  /** The recursive watcher failed: stop it, and try again after a pause. */
  private recursiveFailed(): void {
    this.inner?.close();
    this.inner = null;
    this.innerIno = null;
    this.retryLater();
  }

  private retryLater(): void {
    if (!this.running || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.schedule(null);
    }, this.watchRetryMs);
    this.retryTimer.unref?.();
  }

  /** Without a recursive watcher: watch the widgets folder and every widget folder in it. */
  private async armFolders(): Promise<void> {
    this.closeFolderWatchers();
    let names: string[] = [];
    try {
      names = (await readdir(this.widgetsDir, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
        .map((entry) => entry.name);
    } catch {
      return;
    }
    const open = (path: string, folder: string | null): void => {
      try {
        const watcher = this.watchFn(path, { persistent: false }, (_event, filename) =>
          this.schedule(folder ?? this.folderOf(filename)),
        );
        watcher.on("error", () => {
          watcher.close();
          this.folderWatchers = this.folderWatchers.filter((item) => item !== watcher);
          this.retryLater();
        });
        this.folderWatchers.push(watcher);
      } catch {
        console.error(
          "cannot watch folder; widget live reload is partial for",
          basename(this.rice),
        );
        this.retryLater();
      }
    };
    open(this.widgetsDir, null);
    for (const name of names) open(join(this.widgetsDir, name), name);
  }

  /**
   * Watch the whole widgets folder (one recursive watcher). It is re-aimed when the folder is
   * replaced; the rice-folder watcher reports the folder itself appearing or vanishing. When the
   * recursive watcher cannot start or fails, one watcher per widget folder takes over, and the
   * recursive one is tried again later.
   */
  private async armInner(): Promise<void> {
    if (!this.running) return;
    let ino: number | null = null;
    try {
      const info = await stat(this.widgetsDir);
      if (info.isDirectory()) ino = info.ino;
    } catch {
      // No widgets folder yet.
    }
    if (ino === this.innerIno && (ino === null || this.inner !== null)) {
      // The recursive watcher runs. Nothing else to do.
      if (ino !== null) this.closeFolderWatchers();
      return;
    }
    this.inner?.close();
    this.inner = null;
    this.innerIno = ino;
    if (ino === null) {
      this.closeFolderWatchers();
      return;
    }
    try {
      this.inner = this.watchFn(this.widgetsDir, { recursive: true, persistent: false }, (_e, f) =>
        this.schedule(this.folderOf(f)),
      );
      this.inner.on("error", () => {
        console.error("file watch failed; widget live reload retries for", basename(this.rice));
        this.recursiveFailed();
      });
      this.closeFolderWatchers();
    } catch {
      console.error(
        "cannot watch folder recursively; widget live reload uses folders for",
        basename(this.rice),
      );
      this.inner = null;
      this.innerIno = null;
      await this.armFolders();
      this.retryLater();
    }
  }
}
