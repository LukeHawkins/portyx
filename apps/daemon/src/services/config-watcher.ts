import { join } from "node:path";
import type { PortyxConfig } from "@shared";
import type { ConfigStore } from "./config-store";
import { DirWatch } from "./dir-watch";
import type { EventBus } from "./event-bus";

export interface ConfigWatcherOptions {
  /** Quiet time after the last file event before a reload (ms). Default 150. */
  debounceMs?: number;
  /**
   * Runs after a valid outside edit was applied, like the re-scan after an import (monitors
   * refresh and publish `services` and `shortcuts`). A failure is swallowed.
   */
  afterReload?: (config: PortyxConfig) => Promise<void>;
}

/**
 * Live reload for `config.json`. When the file changes from outside the daemon (a hand or AI
 * edit), the store re-reads it and every open tab gets a `config` event. The daemon's own writes
 * are ignored by content hash, so there is no reload loop. One watcher; inert until `start()`.
 */
export class ConfigWatcher {
  private readonly debounceMs: number;
  private readonly watch: DirWatch;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly store: ConfigStore,
    private readonly bus: EventBus,
    private readonly options: ConfigWatcherOptions = {},
  ) {
    this.debounceMs = options.debounceMs ?? 150;
    this.watch = new DirWatch(store.directory, ["config.json"], () => this.schedule());
  }

  /** Load the config (so the store knows the file content it started from), then watch. */
  async start(): Promise<void> {
    await this.store.read();
    this.watch.start();
  }

  /** Release the watcher and cancel a pending reload. */
  stop(): void {
    this.watch.stop();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Path of the watched file (for logs and docs). */
  get file(): string {
    return join(this.store.directory, "config.json");
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.reload().catch(() => {});
    }, this.debounceMs);
    this.timer.unref?.();
  }

  /** Re-read now. Publishes `config` only for a valid outside change. */
  async reload(): Promise<void> {
    const result = await this.store.reloadFromDisk();
    if (result.status !== "reloaded") return;
    this.bus.publish({ type: "config", data: result.config });
    await this.options.afterReload?.(result.config).catch(() => {});
  }
}
