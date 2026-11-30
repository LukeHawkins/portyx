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
  /**
   * The user's rice folder files, so a setup moves to another Mac with its look and its widgets:
   * `theme.css` and `widgets/<id>/tile.tsx` + `widgets/<id>/widget.json`. Generated guides are not
   * included. Absent in exports from earlier versions.
   */
  rice?: RiceBundle;
}

/** One rice folder file in an export or backup. */
export interface RiceFile {
  /** Relative path: `theme.css`, `widgets/<id>/tile.tsx` or `widgets/<id>/widget.json` only. */
  path: string;
  /** UTF-8 text, within the per-file limits (THEME_MAX_BYTES, WIDGET_SOURCE_MAX_BYTES). */
  content: string;
}

export interface RiceBundle {
  files: RiceFile[];
}

/** The whole rice bundle in one export may not be larger than this (UTF-8 bytes). */
export const RICE_EXPORT_MAX_BYTES = 2 * 1024 * 1024;

/** `GET /api/config/backup`. */
export interface BackupStatus {
  /** Effective folder: `settings.backupDir`, else env `PORTYX_BACKUP_DIR`, else `<data dir>/backups`. */
  dir: string;
  /** True when `dir` is the default folder (no chosen folder, no env). */
  isDefault: boolean;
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
export type RestoreNote =
  | "ai_token_not_restored"
  | "gateway_not_restored"
  | "widgets_off"
  | "rice_files_replaced"
  | "theme_incoming";

/**
 * 200 body from `POST /api/config/restore`: the restored config, plus `restoreNotes` only
 * when there is at least one note.
 */
export type RestoreResponse = PortyxConfig & {
  restoreNotes?: RestoreNote[];
  /**
   * Ids of widgets that arrived with this import or restore. They are code, so they start
   * switched off (added to `settings.disabledWidgets`); the user turns each on in Settings.
   * Present only when at least one widget arrived (`restoreNotes` then holds `widgets_off`).
   */
  widgetsOff?: string[];
  /**
   * Local rice files that the bundle replaced (relative paths). The daemon keeps a copy of each
   * in `replacedDir` before it writes (note `rice_files_replaced`). Absent when nothing was replaced.
   */
  replacedFiles?: string[];
  /** Absolute path of the folder that holds the copies of `replacedFiles`. */
  replacedDir?: string;
  /**
   * True when the bundle carried a theme.css. It is held as an incoming theme and is not active
   * until the user accepts it (note `theme_incoming`), because a theme could disguise the
   * dashboard, for example the widget switches.
   */
  themeIncoming?: boolean;
};

/** `POST /api/config/import` 200 body: the same shape as a restore answer. */
export type ImportResponse = RestoreResponse;

/**
 * 400 body from `POST /api/config/import` and `POST /api/config/restore`. Nothing was
 * written. Follows the repo error shape `{ error, code, details? }` (.claude/CONVENTIONS.md).
 */
export interface ImportErrorResponse {
  error: string;
  code: "invalid_config";
  details: { issues: string[] };
}
