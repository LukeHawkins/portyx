# CONFIG-BACKUP.md: user data is lost when the Mac is wiped

Status: **built 2026-10-31** (branch `config-backup`). Items 1 to 5 below are done: export and import in Settings, automatic backup to a folder the user picks, the UI prefs moved into `config.json`, restore on first run, and `PORTYX_BACKUP_DIR` in `ops/install.sh` + README. The Homebrew formula (PLAN.md Phase 20) must pass the backup folder the same way.

Review decisions recorded at build time:
- A fresh config (no shortcuts and no services) is never backed up, so a new Mac cannot rotate out the real backups.
- Import and restore keep this Mac's `backupDir`; the folder belongs to the machine, not to the file.
- Import rejects a file without `config.shortcuts` and `config.services` arrays.
- Rotation deletes only files named `config-<timestamp>.json`, never other files in the folder.

## What happened (2026-10-12)

- In 2026-10, IT moved this Mac from Jamf to Intune. The move wiped the Mac.
- A backup ran before the wipe (`Cloud/System/mac-*-backup-2026-10-11.zip`). It saved the repo, `.env.local`, the launchd plists and `~/.claude`.
- The backup took only `Library/Fonts` and `Library/LaunchAgents` from `~/Library`. It did not take `~/Library/Application Support/portyx/`.
- Result: **all user shortcuts (bookmarks) are lost.** No copy exists in Cloud, in git history or anywhere else.
- To-dos survived: they sync to Apple Reminders (iCloud), and `TodoSync` pulls them back.
- After the restore, the daemon wrote a new empty `config.json`. Every shortcut must be added again by hand.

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

1. **Export and import.** Settings gets "Export config" (one JSON file) and "Import config". The import validates against the config schema (`config-validation.ts`) before it writes.
2. **Automatic backup.** The daemon writes a copy of `config.json` to a backup folder that the user selects (for example `~/Cloud/System/portyx/`). It writes after each config change, debounced. It keeps the last N copies with a timestamp in the name. It never overwrites the only copy.
3. **One source of truth for UI settings.** Move the `localStorage` keys (theme, labels, sweep, accent) into `config.json` so the export holds them too. `localStorage` stays only as the no-flash cache.
4. **Restore on first run.** If `config.json` is new or empty and a backup folder holds a copy, first run offers "Restore from backup" (fits the Phase 16 first-run flow).
5. **Installer and Homebrew.** `ops/install.sh` (and a future `brew` formula/`brew services`) asks for the backup folder, or reads it from `.env.local` / config. The README states where user data lives and how to move it to a new Mac.

## Tests (minimum)

- Export, then import into an empty `PORTYX_CONFIG_DIR`, gives an identical config.
- Import rejects a malformed or wrong-schema file and leaves the current config unchanged.
- Backup writes are atomic, rotate at N, and never delete the newest copy.
- First run with an empty config and a backup present offers the restore.

## Before this was built (history)

The workaround was to copy `~/Library/Application Support/portyx/config.json` to Cloud by hand after each shortcut change. Now set the backup folder in Settings → Backup instead.
