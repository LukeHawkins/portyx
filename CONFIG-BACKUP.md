# CONFIG-BACKUP.md: user data is lost when the Mac is wiped

Status: **built 2026-10-31** (branch `config-backup`). Items 1 to 5 below are done: export and import in Settings, automatic backup to a folder the user picks, the UI prefs moved into `config.json`, restore on first run, and `PORTYX_BACKUP_DIR` in `ops/install.sh` + README. The Homebrew formula does not pass a backup folder: with a Homebrew install, set the folder in Settings > Backup. `PORTYX_BACKUP_DIR` applies only to the `ops/install.sh` install.

Review decisions recorded at build time:
- A fresh config (no shortcuts and no services) is never backed up, so a new Mac cannot rotate out the real backups.
- Import and restore keep this Mac's `backupDir`. The folder belongs to the machine, not to the file. An import keeps this Mac's `gateway`.
- A restore takes the backup's `gateway` only when its `baseUrl` is empty or an http(s) URL with a loopback host (127.x, `localhost`, `[::1]`). The backup folder can be shared or synced. Any other gateway is not restored. The restore keeps this Mac's current gateway and returns the note `gateway_not_restored`.
- A restore returns `restoreNotes` only when it has a note. `ai_token_not_restored` means the restored gateway is not empty and no AI token is stored, because backups never hold the AI token.
- Exports and backups hold no to-dos.
- Import rejects a file without `config.shortcuts` and `config.services` arrays.
- Rotation deletes only files named `config-<timestamp>.json`, never other files in the folder.

## What happened

A Mac wipe or a move to a new Mac loses every shortcut, because a general Mac backup does not copy `~/Library/Application Support/portyx/`. To-dos survive: they sync to Apple Reminders.

## Root cause

portyx keeps all user data in local files, with no export and no backup:

| Data | Location | Survives a wipe? |
|---|---|---|
| Shortcuts, pinned services, settings (`config.json`) | `~/Library/Application Support/portyx/` (or `PORTYX_CONFIG_DIR`) | No |
| To-dos (`todos.json`) | same folder | Yes, through Apple Reminders |
| Theme, labels, clock sweep, accent colour | Safari `localStorage` (`portyx.*` keys) | No |
| Favicon and title cache | `~/Library/Caches/portyx/` | Not needed: the daemon fetches them again |
| Gateway token, env | repo `.env.local` | Only if a backup takes it |

A general Mac backup does not know about `Application Support`. A user who reinstalls or moves to a new Mac loses everything in rows 1 and 3.

## What the fix must do

1. **Export and import.** Settings gets "Export" (one JSON file) and "Import". The import validates against the config schema (`config-validation.ts`) before it writes.
2. **Automatic backup.** The daemon writes a copy of `config.json` to a backup folder that the user selects (for example a folder in iCloud Drive). It writes after each config change, debounced. It keeps the last N copies with a timestamp in the name. It never overwrites the only copy.
3. **One source of truth for UI settings.** Move the `localStorage` keys (theme, labels, sweep, accent) into `config.json` so the export holds them too. `localStorage` stays only as the no-flash cache.
4. **Restore on first run.** If `config.json` is new or empty and a backup folder holds a copy, first run shows a "Restore" button (fits the Phase 16 first-run flow).
5. **Installer and Homebrew.** `ops/install.sh` (and a future `brew` formula/`brew services`) asks for the backup folder, or reads it from `.env.local` / config. The README states where user data lives and how to move it to a new Mac.

## Tests (minimum)

- Export, then import into an empty `PORTYX_CONFIG_DIR`, gives an identical config.
- Import rejects a malformed or wrong-schema file and leaves the current config unchanged.
- Backup writes are atomic, rotate at N, and never delete the newest copy.
- First run with an empty config and a backup present offers the restore.

## Before this was built (history)

The workaround was to copy `~/Library/Application Support/portyx/config.json` to a cloud folder by hand after each shortcut change. Now set the backup folder in Settings → Backup instead.
