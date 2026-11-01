import { createHash } from "node:crypto";
import { open, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { THEME_FILE, THEME_MAX_BYTES, type ThemeState } from "@shared";
import { DirWatch } from "./dir-watch";

/** Default rice folder: `~/.config/portyx/`. Overridable with `PORTYX_RICE_DIR`. */
export function defaultRiceDir(): string {
  const fromEnv = process.env.PORTYX_RICE_DIR?.trim();
  return resolve(fromEnv || join(homedir(), ".config", "portyx"));
}

export interface ThemeServiceOptions {
  /** The rice folder. Defaults to `PORTYX_RICE_DIR`, else `~/.config/portyx/`. Never created. */
  dir?: string;
  /** Quiet time after the last file event before a reload (ms). Default 100. */
  debounceMs?: number;
}

/** Content hash used as the theme `version` and the HTTP `ETag`. */
function hashBytes(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex").slice(0, 16);
}

/**
 * Serves the user's theme file (`<rice dir>/theme.css`). The file is untrusted input: it is read
 * only when it is a regular file of at most `THEME_MAX_BYTES`, and it is only ever served as
 * `text/css`. A missing folder or file simply means "no theme". One watcher on the folder
 * pushes a `theme` event (debounced) whenever the served state changes. Inert until `start()`.
 */
export class ThemeService {
  private readonly dir: string;
  private readonly path: string;
  private readonly debounceMs: number;
  private readonly watch: DirWatch;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private loaded = false;
  private stateNow: ThemeState;
  private cssNow = "";
  private readonly listeners = new Set<(state: ThemeState) => void>();

  constructor(options: ThemeServiceOptions = {}) {
    this.dir = resolve(options.dir ?? defaultRiceDir());
    this.path = join(this.dir, THEME_FILE);
    this.debounceMs = options.debounceMs ?? 100;
    this.stateNow = { path: this.path, exists: false, version: null, error: null };
    this.watch = new DirWatch(this.dir, [THEME_FILE], () => this.schedule());
  }

  /** Observe every state change (the app publishes it as a `theme` event). */
  onChange(listener: (state: ThemeState) => void): void {
    this.listeners.add(listener);
  }

  /** Load once, then watch. Idempotent. */
  start(): void {
    this.watch.start();
    void this.reload().catch(() => {});
  }

  /** Release the watcher and cancel a pending reload. */
  stop(): void {
    this.watch.stop();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** The current state, loading the file first if nothing has loaded it yet. */
  async state(): Promise<ThemeState> {
    if (!this.loaded) await this.reload();
    return this.stateNow;
  }

  /** The CSS that matches `state().version`. Empty when there is no theme. */
  async css(): Promise<{ css: string; state: ThemeState }> {
    const state = await this.state();
    return { css: this.cssNow, state };
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.reload().catch(() => {});
    }, this.debounceMs);
    this.timer.unref?.();
  }

  /** Read the file now; notify listeners when the served state changed. Never rejects on I/O. */
  async reload(): Promise<void> {
    const { state, css } = await this.readFile();
    const first = !this.loaded;
    const changed = JSON.stringify(state) !== JSON.stringify(this.stateNow);
    this.loaded = true;
    this.stateNow = state;
    this.cssNow = css;
    if (changed && !first) for (const listener of this.listeners) listener(state);
  }

  private async readFile(): Promise<{ state: ThemeState; css: string }> {
    const base = { path: this.path };
    const none = { state: { ...base, exists: false, version: null, error: null }, css: "" };
    const refuse = (error: string) => ({
      state: { ...base, exists: false, version: null, error },
      css: "",
    });
    try {
      const info = await stat(this.path);
      // A directory or a FIFO must never be opened: a FIFO would block the read.
      if (!info.isFile()) return refuse("theme.css is not a regular file");
      if (info.size > THEME_MAX_BYTES) {
        return refuse(`theme.css is larger than ${THEME_MAX_BYTES} bytes`);
      }
      const handle = await open(this.path, "r");
      try {
        // Read one byte past the limit: the file may have grown since the stat.
        const buffer = Buffer.alloc(THEME_MAX_BYTES + 1);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
        if (bytesRead > THEME_MAX_BYTES) {
          return refuse(`theme.css is larger than ${THEME_MAX_BYTES} bytes`);
        }
        const bytes = buffer.subarray(0, bytesRead);
        return {
          state: { ...base, exists: true, version: hashBytes(bytes), error: null },
          css: new TextDecoder().decode(bytes),
        };
      } finally {
        await handle.close();
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      // A missing file, or a missing or non-directory folder, is simply "no theme".
      if (code === "ENOENT" || code === "ENOTDIR") return none;
      return refuse("theme.css could not be read");
    }
  }
}
