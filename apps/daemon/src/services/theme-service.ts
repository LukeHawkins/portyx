import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath, rename, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { THEME_FILE, THEME_INCOMING_FILE, THEME_MAX_BYTES, type ThemeState } from "@shared";
import { DirWatch } from "./dir-watch";
import { createMutex, type Mutex } from "./mutex";
import { REPLACED_DIR, ReplacedCopies } from "./rice-bundle";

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

/** Why accepting or discarding the incoming theme failed (the route maps each code to a status). */
export class ThemeIncomingError extends Error {
  constructor(
    readonly code:
      | "no_incoming"
      | "theme_is_link"
      | "theme_not_file"
      | "incoming_is_link"
      | "replaced_unusable",
  ) {
    super(code);
  }
}

/**
 * Serves the user's theme file (`<rice dir>/theme.css`). The file is untrusted input: it is read
 * only when it is a regular file of at most `THEME_MAX_BYTES`, and it is only ever served as
 * `text/css`. A missing folder or file simply means "no theme". One watcher on the folder
 * pushes a `theme` event (debounced) whenever the served state changes. Inert until `start()`.
 *
 * An imported or restored theme is held as `theme.incoming.css` and is never served. `state().incoming`
 * tells the UI it waits. `acceptIncoming` makes it the theme (the old theme is kept as a copy in
 * `.replaced/`); `discardIncoming` deletes it.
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
  // Reloads run one at a time, in call order: a slow older read can never overwrite the
  // state of a newer one.
  private readonly reloadLock: Mutex = createMutex();
  // Accept and discard run one at a time.
  private readonly incomingLock: Mutex = createMutex();
  // When `theme.css` is a symlink (dotfile managers such as stow), its target may live in
  // another folder. A second watcher follows the resolved target.
  private targetWatch: DirWatch | null = null;
  private targetPath: string | null = null;
  private running = false;

  constructor(options: ThemeServiceOptions = {}) {
    this.dir = resolve(options.dir ?? defaultRiceDir());
    this.path = join(this.dir, THEME_FILE);
    this.debounceMs = options.debounceMs ?? 100;
    this.stateNow = { path: this.path, exists: false, version: null, error: null };
    this.watch = new DirWatch(this.dir, [THEME_FILE, THEME_INCOMING_FILE], () => this.schedule());
  }

  /** Absolute path of the rice folder. */
  get folder(): string {
    return this.dir;
  }

  /** Observe every state change (the app publishes it as a `theme` event). */
  onChange(listener: (state: ThemeState) => void): void {
    this.listeners.add(listener);
  }

  /** Load once, then watch. Idempotent. */
  start(): void {
    this.running = true;
    this.watch.start();
    void this.reload().catch(() => {});
  }

  /** Release the watcher and cancel a pending reload. */
  stop(): void {
    this.running = false;
    this.watch.stop();
    this.targetWatch?.stop();
    this.targetWatch = null;
    this.targetPath = null;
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
  reload(): Promise<void> {
    return this.reloadLock(() => this.runReload());
  }

  private async runReload(): Promise<void> {
    await this.followTarget();
    const read = await this.readFile();
    const { css } = read;
    const state: ThemeState = (await this.hasIncoming())
      ? { ...read.state, incoming: true }
      : read.state;
    const first = !this.loaded;
    const changed = JSON.stringify(state) !== JSON.stringify(this.stateNow);
    this.loaded = true;
    this.stateNow = state;
    this.cssNow = css;
    if (changed && !first) for (const listener of this.listeners) listener(state);
  }

  /**
   * What the held incoming theme is: a regular file, a link (never read or used, but the user can
   * discard it), or nothing.
   */
  private async incomingKind(): Promise<"file" | "link" | null> {
    try {
      const info = await lstat(join(this.dir, THEME_INCOMING_FILE));
      if (info.isFile()) return "file";
      return info.isSymbolicLink() ? "link" : null;
    } catch {
      return null;
    }
  }

  /** True when a held incoming theme waits (a file, or a link that only a discard can clear). */
  private async hasIncoming(): Promise<boolean> {
    return (await this.incomingKind()) !== null;
  }

  /**
   * Make the incoming theme the theme. The current `theme.css` is first copied to
   * `.replaced/<timestamp>/theme.css`. Refuses when `theme.css` is a link (a dotfile manager
   * owns it: it is never replaced) or not a regular file. Resolves to the new state.
   */
  acceptIncoming(): Promise<ThemeState> {
    return this.incomingLock(async () => {
      const incoming = join(this.dir, THEME_INCOMING_FILE);
      const kind = await this.incomingKind();
      if (kind === null) throw new ThemeIncomingError("no_incoming");
      // A link is never used: it could point at any file on this Mac.
      if (kind === "link") throw new ThemeIncomingError("incoming_is_link");
      try {
        const current = await lstat(this.path);
        if (current.isSymbolicLink()) throw new ThemeIncomingError("theme_is_link");
        if (!current.isFile()) throw new ThemeIncomingError("theme_not_file");
        // `.replaced` must be a real folder when it exists (never a link).
        const replaced = await lstat(join(this.dir, REPLACED_DIR)).catch((err: unknown) => {
          if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
          throw err;
        });
        if (replaced && !replaced.isDirectory()) throw new ThemeIncomingError("replaced_unusable");
        await new ReplacedCopies(await realpath(this.dir)).keep(THEME_FILE);
      } catch (err) {
        if (err instanceof ThemeIncomingError) throw err;
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }
      await rename(incoming, this.path);
      await this.reload();
      return this.stateNow;
    });
  }

  /** Delete the incoming theme. A link is removed itself, never its target. Resolves to the new state. */
  discardIncoming(): Promise<ThemeState> {
    return this.incomingLock(async () => {
      if (!(await this.hasIncoming())) throw new ThemeIncomingError("no_incoming");
      await unlink(join(this.dir, THEME_INCOMING_FILE));
      await this.reload();
      return this.stateNow;
    });
  }

  /** Watch the folder of a symlinked `theme.css` target (and stop when it is not a link). */
  private async followTarget(): Promise<void> {
    if (!this.running) return;
    let target: string | null = null;
    try {
      const real = await realpath(this.path);
      if (real !== this.path && dirname(real) !== this.dir) target = real;
    } catch {
      // Missing or dangling: nothing to follow.
    }
    if (target === this.targetPath) return;
    this.targetWatch?.stop();
    this.targetWatch = null;
    this.targetPath = target;
    if (target) {
      this.targetWatch = new DirWatch(dirname(target), [basename(target)], () => this.schedule());
      this.targetWatch.start();
    }
  }

  private async readFile(): Promise<{ state: ThemeState; css: string }> {
    const base = { path: this.path };
    const none = { state: { ...base, exists: false, version: null, error: null }, css: "" };
    const refuse = (error: string) => ({
      state: { ...base, exists: false, version: null, error },
      css: "",
    });
    try {
      // O_NONBLOCK: opening a FIFO must not wait for a writer. Check the kind and size on the
      // open handle (fstat), so the file cannot be swapped between the check and the read.
      const handle = await open(this.path, constants.O_RDONLY | constants.O_NONBLOCK);
      try {
        const info = await handle.stat();
        if (!info.isFile()) return refuse("theme.css is not a regular file");
        if (info.size > THEME_MAX_BYTES) {
          return refuse(`theme.css is larger than ${THEME_MAX_BYTES} bytes`);
        }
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
