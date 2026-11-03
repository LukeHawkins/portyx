/**
 * The config export / import / backup contract. One envelope serves all three:
 * `GET /api/config/export` returns it, `POST /api/config/import` accepts it, and
 * every automatic backup file is one. See CONFIG-BACKUP.md.
 */

import type { PortyxConfig } from "./config";

/** Marks a JSON file as a portyx config export. */
export const CONFIG_EXPORT_FORMAT = "portyx-config";

/** Bump when the envelope or config shape changes incompatibly. */
export const CONFIG_EXPORT_VERSION = 1;

/** Backup files are named `config-<timestamp>.json`; the daemon keeps the newest N. */
export const BACKUP_KEEP = 20;

export interface ConfigExport {
  format: typeof CONFIG_EXPORT_FORMAT;
  version: number;
  /** ISO 8601 time the export or backup was written. */
  exportedAt: string;
  config: PortyxConfig;
}

/** `GET /api/config/backup`. */
export interface BackupStatus {
  /** Effective folder: `settings.backupDir`, else env `PORTYX_BACKUP_DIR`, else null (backup off). */
  dir: string | null;
  /** `exportedAt` of the newest backup file in `dir`, or null when there is none. */
  lastBackupAt: string | null;
  /** Number of backup files in `dir`. */
  count: number;
  /** The last backup write error, or null after a successful write. */
  error: string | null;
  /**
   * First-run restore offer. Set only when the current config is fresh (no shortcuts
   * and no services) and `dir` holds a valid backup; otherwise null.
   */
  restore: { file: string; exportedAt: string } | null;
}

/**
 * `POST /api/config/restore` body: the exact file the notice showed
 * (`BackupStatus.restore.file`). The daemon restores that file or refuses.
 */
export interface RestoreRequest {
  file: string;
}

/**
 * A follow-up the user must do after a restore, as a stable code.
 * - `ai_token_not_restored`: the restored gateway is not the default and no AI token is
 *   stored (backups never hold it).
 * - `gateway_not_restored`: the backup named a gateway that is not empty and not on this Mac
 *   (loopback). A file must never repoint the AI token, so this Mac's gateway was kept.
 */
export type RestoreNote = "ai_token_not_restored" | "gateway_not_restored";

/**
 * 200 body from `POST /api/config/restore`: the restored config, plus `restoreNotes` only
 * when there is at least one note.
 */
export type RestoreResponse = PortyxConfig & { restoreNotes?: RestoreNote[] };

/**
 * 400 body from `POST /api/config/import` and `POST /api/config/restore`. Nothing was
 * written. Follows the repo error shape `{ error, code, details? }` (.claude/CONVENTIONS.md).
 */
export interface ImportErrorResponse {
  error: string;
  code: "invalid_config";
  details: { issues: string[] };
}
