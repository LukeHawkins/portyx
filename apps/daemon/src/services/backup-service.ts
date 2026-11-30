import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  BACKUP_KEEP,
  type BackupStatus,
  CONFIG_EXPORT_FORMAT,
  CONFIG_EXPORT_VERSION,
  type ConfigExport,
  type PortyxConfig,
  type RiceBundle,
} from "@shared";
import { type ConfigStore, DATA_DIR_MODE, DATA_FILE_MODE } from "./config-store";
import { createMutex, type Mutex } from "./mutex";
import { CONFIG_DOCUMENT_MAX_BYTES, collectRiceBundle, riceDigest } from "./rice-bundle";
import { defaultRiceDir } from "./theme-service";

/**
 * Backup file names are `config-<UTC timestamp, filename-safe>.json`. The pattern is
 * deliberately strict: rotation deletes ONLY names that match it, so a backup folder
 * shared with other files (a Cloud folder) is never touched beyond our own copies.
 */
const BACKUP_FILE = /^config-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.json$/;

/** True when `name` is one of our backup files. */
export function isBackupFile(name: string): boolean {
  return BACKUP_FILE.test(name);
}

/** `config-2026-10-31T12-00-00-123Z.json` for the given instant (UTC, no `:` or `.`). */
export function backupFileName(at: Date): string {
  return `config-${at.toISOString().replace(/[:.]/g, "-")}.json`;
}

/** Result of validating an untrusted document (injected so services never import routes). */
export type BackupValidator = (
  doc: unknown,
) => { ok: true; config: PortyxConfig; rice?: RiceBundle } | { ok: false; issues: string[] };

export interface BackupServiceOptions {
  /** Validates a backup file's document. Required: the route layer owns the rules. */
  validate: BackupValidator;
  /** Env fallback folder, read at call time. Defaults to `PORTYX_BACKUP_DIR`. */
  envDir?: () => string | undefined;
  /** Quiet time after the last change before a write (ms). Default 2000. */
  debounceMs?: number;
  /** How many backup files to keep. Default `BACKUP_KEEP`. */
  keep?: number;
  /** Clock, injectable for tests. */
  now?: () => Date;
  /** The rice folder a backup reads. Read at call time. Defaults to `PORTYX_RICE_DIR`, else `~/.config/portyx/`. */
  riceDir?: () => string;
  /** The least time between two backups that a rice file change causes (ms). Default 60000. */
  riceMinIntervalMs?: number;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Generic text per failure code. Nothing here may carry a path or a raw fs message. */
const BACKUP_ERRORS = {
  backup_permission: "The backup folder is not writable.",
  backup_no_space: "The backup folder is full.",
  backup_folder_unavailable: "The backup folder is not available.",
  backup_failed: "The backup could not be written.",
} as const;

/** Map a failure to `<code>: <generic text>` for the status. The detail goes to the log. */
export function backupErrorMessage(err: unknown): string {
  const errno = (err as { code?: unknown } | null)?.code;
  let code: keyof typeof BACKUP_ERRORS = "backup_failed";
  if (errno === "EACCES" || errno === "EPERM" || errno === "EROFS") code = "backup_permission";
  else if (errno === "ENOSPC" || errno === "EDQUOT") code = "backup_no_space";
  else if (errno === "ENOENT" || errno === "ENOTDIR" || errno === "EEXIST")
    code = "backup_folder_unavailable";
  return `${code}: ${BACKUP_ERRORS[code]}`;
}

/**
 * A backup file the scan accepted: it parses, and `at` is the time used to rank it. The scan keeps
 * a hash of the config and a fingerprint of the rice files, not the parsed text, because it holds
 * many files at once.
 */
interface BackupEntry {
  name: string;
  at: number;
  /** `exportedAt` of the file, or null when it is missing. */
  exportedAt: string | null;
  /** Hash of the file's config (see `configHash`); "" when the config is not an object. */
  config: string;
  /** Fingerprint of the file's rice bundle ("" when it holds no rice files). */
  rice: string;
  /** True when the name holds a real, non-future time: only these count toward the keep limit. */
  counts: boolean;
  /** True when the file's config holds a shortcut or a service (not a fresh config). */
  real: boolean;
}

/** A config text above this size makes a file "not one of ours" (a real config is a few KB). */
const BACKUP_CONFIG_MAX_BYTES = 2 * 1024 * 1024;

/**
 * A rice backup replaces the newest backup, instead of adding one, while the chain of rice
 * backups is this young. The chain starts at its first backup, so the window does not move with
 * each edit.
 */
const RICE_COALESCE_MS = 10 * 60_000;

/** JSON with the keys of every object sorted, so the same config always gives the same text. */
function canonical(value: unknown): string | undefined {
  return JSON.stringify(value, (_key, v) =>
    isObject(v)
      ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)))
      : v,
  );
}

/** A hash of a config, same for equal configs whatever the key order. "" when it is not an object. */
function configHash(config: unknown): string {
  const text = isObject(config) ? canonical(config) : undefined;
  return text === undefined ? "" : createHash("sha256").update(text).digest("hex");
}

/** The instant in a backup file name (`config-2026-10-31T12-00-00-123Z.json`), or NaN. */
function nameTime(name: string): number {
  const m = /^config-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z\.json$/.exec(name);
  return m ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) : Number.NaN;
}

/** A backup larger than this is not one of ours (a real config is a few KB, a rice bundle is capped). */
const BACKUP_MAX_BYTES = CONFIG_DOCUMENT_MAX_BYTES;

/**
 * A config with no shortcuts and no services: a fresh install, nothing worth restoring. A backup
 * decision also looks at the rice files (a user with only rice files has data to keep).
 */
export function isFreshConfig(config: PortyxConfig): boolean {
  return config.shortcuts.length === 0 && config.services.length === 0;
}

/**
 * Automatic config backup. After each config write (debounced) it saves a
 * `ConfigExport` to the effective folder, skips the write when the newest backup
 * already holds the same config and the same rice files, and keeps the newest N files.
 * A change of a rice file (`noteRiceChange`) also causes a backup, debounced and never more than
 * once per `riceMinIntervalMs`. Every failure is
 * recorded in the status and swallowed: a backup can never crash the daemon or
 * block a config write. Constructed inert; `start()` subscribes and runs one check.
 */
export class BackupService {
  private readonly store: ConfigStore;
  private readonly validate: BackupValidator;
  private readonly envDir: () => string | undefined;
  private readonly debounceMs: number;
  private readonly keep: number;
  private readonly now: () => Date;
  private readonly riceDir: () => string;
  private readonly riceMinIntervalMs: number;
  private readonly serial: Mutex = createMutex();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private riceTimer: ReturnType<typeof setTimeout> | null = null;
  private lastRiceRun = Number.NEGATIVE_INFINITY;
  // The name of the newest backup that a rice change wrote (a later rice change may replace it).
  private lastRiceBackup: string | null = null;
  // When the first backup of the current chain of rice backups was written (ms).
  private riceChainStart = Number.NEGATIVE_INFINITY;
  private unsubscribe: (() => void) | null = null;
  private lastError: string | null = null;

  constructor(store: ConfigStore, options: BackupServiceOptions) {
    this.store = store;
    this.validate = options.validate;
    this.envDir = options.envDir ?? (() => process.env.PORTYX_BACKUP_DIR);
    this.debounceMs = options.debounceMs ?? 2_000;
    this.keep = options.keep ?? BACKUP_KEEP;
    this.now = options.now ?? (() => new Date());
    this.riceDir = options.riceDir ?? defaultRiceDir;
    this.riceMinIntervalMs = options.riceMinIntervalMs ?? 60_000;
  }

  /** Subscribe to config writes and run the start-up check. Idempotent. */
  start(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = this.store.onWrite(() => this.schedule());
    void this.run();
  }

  /** Unsubscribe and cancel any pending write. */
  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.riceTimer) clearTimeout(this.riceTimer);
    this.riceTimer = null;
  }

  /**
   * A rice file (the theme or a widget file) changed. Back up after the debounce time, and never
   * sooner than `riceMinIntervalMs` after the last backup that a rice change caused. Changes that
   * arrive while a backup is waiting join it: the backup reads the files when it runs. Inert until
   * `start()`.
   */
  noteRiceChange(): void {
    if (!this.unsubscribe || this.riceTimer) return;
    const wait = Math.max(this.debounceMs, this.lastRiceRun + this.riceMinIntervalMs - Date.now());
    this.riceTimer = setTimeout(() => {
      this.riceTimer = null;
      this.lastRiceRun = Date.now();
      void this.run(true);
    }, wait);
    this.riceTimer.unref?.();
  }

  /**
   * Effective folder: `settings.backupDir`, else the env fallback, else the default folder
   * `<config dir>/backups`. Never null: backup is on by default. The first backup creates it.
   */
  async effectiveDir(): Promise<string> {
    const config = await this.store.read();
    return config.settings.backupDir || this.envDir() || this.defaultDir();
  }

  /** The default backup folder, inside the folder that holds `config.json`. */
  defaultDir(): string {
    return join(this.store.directory, "backups");
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run();
    }, this.debounceMs);
    this.timer.unref?.();
  }

  /**
   * Back up now (skipped when off or unchanged). Never rejects. Serialized. `fromRice` is true for
   * the run that a rice change causes: see `backupOnce` for how it differs.
   */
  run(fromRice = false): Promise<void> {
    return this.serial(async () => {
      try {
        await this.backupOnce(fromRice);
      } catch (err) {
        // The raw message holds absolute paths: log it, expose only a code and a fixed text.
        console.warn("config backup failed:", err instanceof Error ? err.message : String(err));
        this.lastError = backupErrorMessage(err);
      }
    });
  }

  /**
   * Cancel the debounce and back up now (skipped when off, fresh or unchanged). Called
   * before an import / restore replaces the config, and on SIGTERM / SIGINT so a change
   * inside the debounce window is never lost when launchd stops the daemon.
   */
  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.run();
  }

  /**
   * One backup check. A run that a rice change caused (`fromRice`) does not add a file when the
   * newest backup is one that an earlier rice change wrote, holds the same config and the chain
   * of rice backups is less than `RICE_COALESCE_MS` old (measured from its first backup): it
   * replaces that file. An AI that edits a widget every minute then cannot push the older restore
   * points out of the keep limit.
   *
   * A fresh config (no shortcut and no service) with rice files is backed up only when no backup
   * with a real config exists. Otherwise a run of rice edits after a reset would fill the keep
   * limit with empty configs and rotate the only real backup away. Rotation also removes fresh
   * backups before real ones.
   */
  private async backupOnce(fromRice: boolean): Promise<void> {
    const dir = await this.effectiveDir();
    const config = await this.store.read();
    const rice = await collectRiceBundle(this.riceDir());
    // Never back up a fresh config (start-up, a settings PATCH before a restore, or a
    // corrupt config.json that fell back to defaults): it would rotate real backups away.
    // Rice files are user data too: a user with only rice files and no shortcuts is backed up.
    if (isFreshConfig(config) && rice.files.length === 0) return;
    await mkdir(dir, { recursive: true, mode: DATA_DIR_MODE });

    const { taken, entries } = await this.scan(dir);
    const fresh = isFreshConfig(config);
    if (fresh && entries.some((e) => e.real)) return;
    const newest = entries.at(-1);
    const hash = configHash(JSON.parse(JSON.stringify(config)));
    if (newest && newest.config === hash && newest.rice === riceDigest(rice)) {
      this.lastError = null;
      return;
    }
    const replace =
      fromRice &&
      newest?.counts &&
      newest.name === this.lastRiceBackup &&
      newest.config === hash &&
      this.now().getTime() - this.riceChainStart < RICE_COALESCE_MS
        ? newest
        : null;

    // Pick a name that is not taken, so two writes in one millisecond never overwrite.
    let at = this.now();
    let name = backupFileName(at);
    // Any pattern-matching name is taken, parseable or not: never replace a file we did not count.
    while (taken.has(name)) {
      at = new Date(at.getTime() + 1);
      name = backupFileName(at);
    }
    const body: ConfigExport = {
      format: CONFIG_EXPORT_FORMAT,
      version: CONFIG_EXPORT_VERSION,
      exportedAt: at.toISOString(),
      config,
      rice,
    };
    // Temp file in the same folder, then rename: a crash never leaves a truncated backup.
    // The temp name starts with "." and ends ".tmp", so it never matches a backup name.
    const tmp = join(dir, `.${name}.${randomUUID()}.tmp`);
    try {
      await writeFile(tmp, `${JSON.stringify(body, null, 2)}\n`, {
        encoding: "utf8",
        mode: DATA_FILE_MODE,
      });
      await rename(tmp, join(dir, name));
    } catch (err) {
      await unlink(tmp).catch(() => {});
      throw err;
    }
    this.lastError = null;

    this.lastRiceBackup = fromRice ? name : null;
    if (!replace) this.riceChainStart = at.getTime();
    if (replace) await unlink(join(dir, replace.name)).catch(() => {});

    // Rotate: keep the newest N; never the file just written; only our own names. A file that
    // does not parse or is dated in the future is never deleted and does not count toward N.
    // Fresh backups go before real ones, and a fresh backup never pushes out a real one.
    const all = [
      ...entries.filter((e) => e.counts && e !== replace),
      { name, at: at.getTime(), real: !fresh },
    ];
    const excess = Math.max(0, all.length - this.keep);
    const order = fresh
      ? all.filter((e) => !e.real)
      : [...all.filter((e) => !e.real), ...all.filter((e) => e.real)];
    for (const old of order.slice(0, excess)) {
      if (old.name === name || !isBackupFile(old.name)) continue;
      await unlink(join(dir, old.name)).catch(() => {});
    }
  }

  /**
   * Scan `dir`. `entries` are the real backups, oldest first: a pattern-matching file counts
   * only when it is a regular file, small, and parses as a JSON object. Each is ranked by the
   * time in its name, unless that time is in the future (a name like `config-2099-...` must
   * not pin a slot): then its modification time is used instead, and a file future-dated in both ranks oldest. `taken` is
   * every pattern-matching name, so a new backup never replaces a file that was not counted.
   *
   * Only the newest `2 * keep` files are read and parsed, one at a time, and the scan keeps a hash
   * of each config, not the parsed text. `skipped` is the number of older files that were not read:
   * they are not rotated (a normal folder never has them).
   */
  private async scan(dir: string): Promise<{
    files: string[];
    taken: Set<string>;
    entries: BackupEntry[];
    skipped: number;
  }> {
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return { files: [], taken: new Set(), entries: [], skipped: 0 };
    }
    const now = this.now().getTime();
    const taken = new Set<string>();
    const candidates: { name: string; at: number; counts: boolean }[] = [];
    for (const name of names) {
      if (!isBackupFile(name)) continue;
      taken.add(name);
      try {
        const info = await stat(join(dir, name));
        if (!info.isFile() || info.size > BACKUP_MAX_BYTES) continue;
        let at = nameTime(name);
        const counts = Number.isFinite(at) && at <= now;
        if (!counts) at = info.mtimeMs <= now ? info.mtimeMs : 0;
        candidates.push({ name, at, counts });
      } catch {
        // vanished meanwhile: not a backup
      }
    }
    candidates.sort((x, y) => x.at - y.at || (x.name < y.name ? -1 : 1));
    const limit = 2 * this.keep;
    const window = candidates.slice(Math.max(0, candidates.length - limit));
    const entries: BackupEntry[] = [];
    for (const { name, at, counts } of window) {
      try {
        const doc: unknown = JSON.parse(await readFile(join(dir, name), "utf8"));
        if (!isObject(doc)) continue;
        // Keep the fingerprints, not the text: the document can hold a large rice bundle.
        const saved = doc.rice;
        const rice =
          isObject(saved) && Array.isArray(saved.files)
            ? riceDigest(saved as unknown as RiceBundle)
            : "";
        const text = isObject(doc.config) ? canonical(doc.config) : undefined;
        if (text !== undefined && text.length > BACKUP_CONFIG_MAX_BYTES) continue;
        const exportedAt =
          typeof doc.exportedAt === "string" && doc.exportedAt.length <= 64 ? doc.exportedAt : null;
        const cfg = isObject(doc.config) ? doc.config : {};
        const real =
          (Array.isArray(cfg.shortcuts) && cfg.shortcuts.length > 0) ||
          (Array.isArray(cfg.services) && cfg.services.length > 0);
        entries.push({
          name,
          at,
          exportedAt,
          config: configHash(doc.config),
          rice,
          counts,
          real,
        });
      } catch {
        // vanished meanwhile, or does not parse: not a backup
      }
    }
    return {
      files: entries.map((e) => e.name),
      taken,
      entries,
      skipped: candidates.length - window.length,
    };
  }

  /** Backup file names in `dir`, oldest first (see `scan`). A missing folder is empty. */
  private async listFiles(dir: string): Promise<string[]> {
    return (await this.scan(dir)).files;
  }

  private async readBackup(dir: string, name: string): Promise<unknown> {
    try {
      return JSON.parse(await readFile(join(dir, name), "utf8"));
    } catch {
      return undefined;
    }
  }

  /**
   * The newest valid backup with a real config, with its validated config. A backup of an empty
   * config that holds rice files is offered only when no backup has a real config, and only when
   * `riceOnly` is true (this Mac holds no rice files, so the backup would bring something back).
   * Null when none.
   */
  async restoreCandidate(
    scanned?: { dir: string; files: string[] },
    riceOnly = true,
  ): Promise<{
    file: string;
    exportedAt: string;
    config: PortyxConfig;
  } | null> {
    const dir = scanned?.dir ?? (await this.effectiveDir());
    if (!dir) return null;
    const files = scanned?.files ?? (await this.listFiles(dir));
    // The newest backup with a real config wins. A backup of an empty config that holds rice
    // files is only the fallback, when no backup has a real config.
    let fallback: { file: string; exportedAt: string; config: PortyxConfig } | null = null;
    for (const name of [...files].reverse()) {
      const doc = await this.readBackup(dir, name);
      const result = this.validate(doc);
      if (!result.ok) continue;
      const fresh = isFreshConfig(result.config);
      if (fresh && (!riceOnly || !result.rice?.files.length)) continue;
      const exportedAt = isObject(doc) && typeof doc.exportedAt === "string" ? doc.exportedAt : "";
      const found = { file: name, exportedAt, config: result.config };
      if (!fresh) return found;
      fallback ??= found;
    }
    return fallback;
  }

  /**
   * Read one named backup for restore. `file` must be a strict-pattern backup name
   * (so it can carry no path), directly in the effective folder, and must validate.
   * Never falls back to another file.
   */
  async readRestorable(
    file: string,
  ): Promise<
    | { ok: true; config: PortyxConfig; gateway: unknown; rice: RiceBundle | null }
    | { ok: false; reason: "bad_name" | "not_found" | "invalid"; issues: string[] }
  > {
    if (!isBackupFile(file)) return { ok: false, reason: "bad_name", issues: [] };
    const dir = await this.effectiveDir();
    if (!dir || !(await this.listFiles(dir)).includes(file)) {
      return { ok: false, reason: "not_found", issues: [] };
    }
    const doc = await this.readBackup(dir, file);
    const result = this.validate(doc);
    if (!result.ok) return { ok: false, reason: "invalid", issues: result.issues };
    // The import rules drop `gateway`; a restore from this daemon's own folder brings it
    // back. It is returned raw: the route checks it like a PATCH before it is used.
    const settings = isObject(doc) && isObject(doc.config) ? doc.config.settings : undefined;
    return {
      ok: true,
      config: result.config,
      gateway: isObject(settings) ? settings.gateway : undefined,
      rice: result.rice ?? null,
    };
  }

  /** The `GET /api/config/backup` payload. */
  async status(): Promise<BackupStatus> {
    const dir = await this.effectiveDir();
    // One scan of the folder serves the count, the newest backup and the restore offer.
    const scan = await this.scan(dir);
    const files = scan.files;
    const lastBackupAt = scan.entries.at(-1)?.exportedAt ?? null;
    let restore: BackupStatus["restore"] = null;
    if (isFreshConfig(await this.store.read())) {
      // A rice-only backup is no restore offer on a Mac that already has rice files: the files
      // there are the same ones (a first run where `portyx init` or an AI wrote the rice).
      const noLocalRice = (await collectRiceBundle(this.riceDir())).files.length === 0;
      const candidate = await this.restoreCandidate({ dir, files }, noLocalRice);
      if (candidate) restore = { file: candidate.file, exportedAt: candidate.exportedAt };
    }
    return {
      dir,
      isDefault: dir === this.defaultDir(),
      lastBackupAt,
      count: files.length + scan.skipped,
      error: this.lastError,
      restore,
    };
  }
}
