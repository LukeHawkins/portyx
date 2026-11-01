import { type FSWatcher, statSync, watch } from "node:fs";
import { basename, dirname } from "node:path";

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * One `fs.watch` on a folder, for changes to a few named files in it. Editors replace files by
 * rename, so the folder is watched, not the file. When the folder does not exist yet, the
 * nearest existing ancestor is watched instead, and the watch moves into the folder the moment
 * it appears (and back out again if it is deleted). Never more than one watcher; no polling.
 */
export class DirWatch {
  private watcher: FSWatcher | null = null;
  private watching: string | null = null;
  private running = false;

  constructor(
    private readonly dir: string,
    private readonly names: readonly string[],
    private readonly onChange: () => void,
  ) {}

  /** Start watching. Idempotent. A failure to watch is logged once and never thrown. */
  start(): void {
    this.running = true;
    this.arm();
  }

  /** Stop watching and release the watcher. */
  stop(): void {
    this.running = false;
    this.close();
  }

  /** The folder to watch now: the real folder, else its nearest existing ancestor. */
  private target(): { path: string; child: string | null } {
    let path = this.dir;
    let child: string | null = null;
    while (!isDir(path)) {
      const parent = dirname(path);
      if (parent === path) break;
      child = basename(path);
      path = parent;
    }
    return { path, child: path === this.dir ? null : child };
  }

  private close(): void {
    this.watcher?.close();
    this.watcher = null;
    this.watching = null;
  }

  private arm(): void {
    if (!this.running) return;
    const { path, child } = this.target();
    if (this.watcher && this.watching === path) return;
    this.close();
    try {
      this.watcher = watch(path, { persistent: false }, (_event, filename) => {
        const wasInside = this.watching === this.dir;
        // Re-aim first: the folder may have appeared or vanished.
        this.arm();
        const vanished = wasInside && this.watching !== this.dir;
        const name = filename === null || filename === undefined ? null : String(filename);
        const relevant =
          name === null || (child === null ? this.names.includes(name) : name === child);
        if (relevant || vanished) this.onChange();
      });
      this.watcher.on("error", () => {
        console.error("file watch failed; live reload paused for", basename(this.dir));
        this.close();
      });
      this.watching = path;
    } catch {
      console.error("cannot watch folder; live reload off for", basename(this.dir));
    }
  }
}
