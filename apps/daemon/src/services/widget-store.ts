import { type FSWatcher, watch } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import {
  WIDGET_ID_PATTERN,
  WIDGET_MODULE_PREFIX,
  WIDGETS_DIR,
  WIDGETS_MAX,
  type WidgetInfo,
  type WidgetManifest,
  type WidgetsResponse,
} from "@shared";
import { DirWatch } from "./dir-watch";
import { createMutex, type Mutex } from "./mutex";
import { defaultRiceDir } from "./theme-service";
import { compileWidgetDir } from "./widget-compiler";
import type { WidgetLookup } from "./widget-lookup";

export interface WidgetStoreOptions {
  /** The rice folder. Defaults to `PORTYX_RICE_DIR`, else `~/.config/portyx/`. Never created. */
  dir?: string;
  /** Quiet time after the last file event before a reload (ms). Default 100. */
  debounceMs?: number;
  /** The ids the user switched off (`settings.disabledWidgets`). Read on every reload. */
  disabled?: () => readonly string[] | Promise<readonly string[]>;
}

/** One scanned widget folder, before the on/off state is added. */
export interface ScannedWidget {
  id: string;
  manifest: WidgetManifest | null;
  js: string | null;
  hash: string | null;
  error: string | null;
}

/**
 * Scan `<rice>/widgets/` and compile every widget folder whose name is a valid id. Folders that
 * are not valid ids and plain files are ignored. At most `WIDGETS_MAX` widgets load; extra
 * folders are listed with an error. A missing folder means no widgets. Results are sorted by id.
 */
export async function scanWidgets(
  riceDir: string,
  cache: Map<string, string> = new Map(),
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
      .filter((name) => WIDGET_ID_PATTERN.test(name))
      .sort();
  } catch {
    return [];
  }
  return Promise.all(
    names.map(async (id, index): Promise<ScannedWidget> => {
      if (index >= WIDGETS_MAX) {
        return {
          id,
          manifest: null,
          js: null,
          hash: null,
          error: `more than ${WIDGETS_MAX} widgets: this one is not loaded`,
        };
      }
      const compiled = await compileWidgetDir(join(widgetsDir, id), { root, cache });
      return { id, ...compiled };
    }),
  );
}

/**
 * The user's widgets. Scans `<rice>/widgets/`, compiles each tile (cached by content hash),
 * and serves the compiled modules. One recursive watcher on the widgets folder, plus one on the
 * rice folder for the widgets folder itself appearing or vanishing, push a `widgets` event
 * (debounced) whenever the list changes. Inert until `start()`.
 */
export class WidgetStore implements WidgetLookup {
  private readonly rice: string;
  private readonly widgetsDir: string;
  private readonly debounceMs: number;
  private readonly readDisabled: () => readonly string[] | Promise<readonly string[]>;
  private readonly outer: DirWatch;
  private inner: FSWatcher | null = null;
  private innerIno: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private loaded = false;
  private scanned: ScannedWidget[] = [];
  private disabled = new Set<string>();
  private cache = new Map<string, string>();
  private last = "";
  private readonly listeners = new Set<(response: WidgetsResponse) => void>();
  // Reloads run one at a time, in call order, like the theme service.
  private readonly lock: Mutex = createMutex();

  constructor(options: WidgetStoreOptions) {
    this.rice = resolve(options.dir ?? defaultRiceDir());
    this.widgetsDir = join(this.rice, WIDGETS_DIR);
    this.debounceMs = options.debounceMs ?? 100;
    this.readDisabled = options.disabled ?? (() => []);
    this.outer = new DirWatch(this.rice, [WIDGETS_DIR], () => this.schedule());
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
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** The current list, loading it first if nothing has loaded it yet. */
  async response(): Promise<WidgetsResponse> {
    if (!this.loaded) await this.reload();
    return this.build();
  }

  /** The compiled module of one widget, or undefined when it is unknown or did not compile. */
  async module(id: string): Promise<{ js: string; hash: string } | undefined> {
    if (!this.loaded) await this.reload();
    const found = this.scanned.find((widget) => widget.id === id);
    if (!found || found.js === null || found.hash === null) return undefined;
    return { js: found.js, hash: found.hash };
  }

  /** One widget's manifest and on/off state (the fetch proxy reads this). Sync: reads the last scan. */
  get(id: string): { manifest: WidgetManifest | null; enabled: boolean } | undefined {
    const found = this.scanned.find((widget) => widget.id === id);
    if (!found) return undefined;
    return { manifest: found.manifest, enabled: !this.disabled.has(id) };
  }

  /** Scan the folder now; notify listeners when the list changed. Never rejects on I/O. */
  reload(): Promise<void> {
    return this.lock(async () => {
      await this.armInner();
      await this.loadDisabled();
      const scanned = await scanWidgets(this.rice, this.cache);
      // Keep only the compiled modules of the current files.
      const used = new Map<string, string>();
      for (const widget of scanned) {
        if (widget.hash !== null && widget.js !== null) used.set(widget.hash, widget.js);
      }
      this.cache = used;
      this.scanned = scanned;
      this.finish();
    });
  }

  /** Read `disabledWidgets` again (after a settings change); notify when an `enabled` flag changed. */
  refreshEnabled(): Promise<void> {
    return this.lock(async () => {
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
    const widgets: WidgetInfo[] = this.scanned.map((widget) => ({
      id: widget.id,
      manifest: widget.manifest,
      enabled: !this.disabled.has(widget.id),
      moduleUrl:
        widget.hash !== null ? `${WIDGET_MODULE_PREFIX}${widget.id}.js?v=${widget.hash}` : null,
      error: widget.error,
    }));
    return { dir: this.widgetsDir, widgets };
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.reload().catch(() => {});
    }, this.debounceMs);
    this.timer.unref?.();
  }

  /**
   * Watch the whole widgets folder (one recursive watcher). It is re-aimed when the folder is
   * replaced; the rice-folder watcher reports the folder itself appearing or vanishing.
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
    if (ino === this.innerIno) return;
    this.inner?.close();
    this.inner = null;
    this.innerIno = ino;
    if (ino === null) return;
    try {
      this.inner = watch(this.widgetsDir, { recursive: true, persistent: false }, () =>
        this.schedule(),
      );
      this.inner.on("error", () => {
        console.error("file watch failed; widget live reload paused for", basename(this.rice));
        this.inner?.close();
        this.inner = null;
        this.innerIno = null;
      });
    } catch {
      console.error("cannot watch folder; widget live reload off for", basename(this.rice));
      this.innerIno = null;
    }
  }
}
