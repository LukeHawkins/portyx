# Data and backup

## Where your data lives

| Data | Location |
|---|---|
| Shortcuts, pinned services, settings | `~/Library/Application Support/portyx/config.json` (or `PORTYX_CONFIG_DIR`) |
| To-dos | `todos.json` in the same folder. Also synced to Apple Reminders. |
| Search history | `history.json` in the same folder. Deleted when you turn history off. |
| Your theme (optional) | `~/.config/portyx/theme.css` (or `PORTYX_RICE_DIR`) |
| Icon and title cache | `~/Library/Caches/portyx/`. Rebuilt on its own. |

If `config.json` cannot be read, portyx moves it to `config.json.corrupt-<time>` in the same folder, starts with defaults and shows a banner. It never deletes the file.

## Why portyx has its own backup

A general Mac backup often skips `Application Support`. A wipe or a new Mac would lose every shortcut. To-dos survive, because they sync to Reminders.

## Back up

- **Export:** Settings > Backup > Export saves one JSON file. Import loads it. The file holds no secrets and no to-dos.
- **Automatic backup:** pick a backup folder in Settings. A synced folder such as iCloud Drive is best. portyx saves a timestamped copy after each change and keeps the newest 20.

With a Homebrew install, set the folder in Settings > Backup.

## Move to a new Mac

1. Install portyx on the new Mac.
2. Set the same backup folder in Settings > Backup.
3. A fresh config shows a notice with a **Restore** button. Click it.

Or use **Import** with an exported file. Your theme file is not in the backup: copy `~/.config/portyx/theme.css` yourself.
