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
- The rice bundle (see "The rice bundle" below) rides in the same file as the config, under `rice`.

## The rice bundle

An export and every automatic backup also carry the user's rice folder (`PORTYX_RICE_DIR`, default `~/.config/portyx/`), so a setup moves to another Mac with its look and its widgets. The `rice` field is `{ files: [{ path, content }] }`. A file from an older version has no `rice` field. An import or restore of such a file leaves the rice folder alone.

What goes in:
- `theme.css`, if it exists.
- For each widget folder with a valid id: `widgets/<id>/tile.tsx` and `widgets/<id>/widget.json`, if they exist. At most 24 widget folders (the same limit as the widget scan).
- Nothing else. The generated guides (`AGENTS.md`, `CLAUDE.md`, `widgets/portyx.d.ts`) never go in.

How the daemon reads the files:
- It reads a regular file only. A link whose real path is outside the rice folder is skipped.
- A file over its limit (256 KB for `theme.css`, 256 KB for a widget file) is skipped. A file that is not UTF-8 text is skipped. The other files still go in.
- The whole bundle stays within `RICE_EXPORT_MAX_BYTES` (2 MB of file text). The daemon sorts the theme and the widgets by the time of their newest file, newest first. It adds each one that still fits and skips the one that does not. So the oldest drop first. A widget is never split: its tile and its manifest go in together or stay out together.

When a backup is written:
- After a config change, as before.
- After a rice file changes (theme or widget). The daemon waits 2 seconds after the first change, so one burst of edits makes one backup. It writes at most one such backup per minute.
- A new backup is skipped only when both the config and the rice files equal the newest backup.

How an import or a restore takes the bundle:
1. The daemon checks the whole bundle before it writes anything. Each path must be exactly `theme.css`, `widgets/<id>/tile.tsx` or `widgets/<id>/widget.json`, with a valid widget id. A `..` path, an absolute path, another file name, a duplicate path, a file over its limit, a total over `RICE_EXPORT_MAX_BYTES`, more than 24 widgets, and text that is not valid UTF-8 are all refused. One bad entry refuses the whole file with the `invalid_config` error and a list of issues. Nothing is written.
2. The daemon refuses the file the same way when a path it would write is a link, or a folder or file of the wrong kind, on this Mac. It never writes through a link.
3. It replaces the config. Every widget id in the bundle is added to `settings.disabledWidgets` first.
4. It writes each file to a temp name, then renames it onto its path. It creates folders as needed. It replaces a file at the same path and leaves all other local files alone.
5. The answer carries `widgetsOff: [ids]` and `restoreNotes` holds `"widgets_off"`.

Widgets arrive switched OFF. A widget is code. A backup folder can be shared or synced, so a planted backup must not be able to run code. A file in the bundle for a widget that already exists here replaces it, and that widget also goes off, because it is new code. The user turns each widget on in Settings.

If the daemon cannot write a rice file after the config is replaced, it answers 500 with the code `rice_write_failed`. The config is then already applied, and the widgets from the file are already off.

Size limits: the import body limit is 16 MB (it was 1 MB). JSON escaping can make the text of a full bundle longer than 2 MB. The same 16 MB limit applies to a backup file the daemon will read.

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
