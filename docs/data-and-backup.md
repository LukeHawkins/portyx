# Data and backup

## Where your data lives

| Data | Location |
|---|---|
| Shortcuts, pinned services, settings | `~/Library/Application Support/portyx/config.json` (or `PORTYX_CONFIG_DIR`) |
| To-dos | `todos.json` in the same folder. Also synced to Apple Reminders. |
| Search history | `history.json` in the same folder. Deleted when you turn history off. |
| Your theme (optional) | `~/.config/portyx/theme.css` (or `PORTYX_RICE_DIR`) |
| Your widgets (optional) | `~/.config/portyx/widgets/<id>/`, with `tile.tsx` and `widget.json` in each |
| Generated guides | `AGENTS.md`, `CLAUDE.md` and `widgets/portyx.d.ts` in the rice folder. portyx rewrites them. They are not in a backup. |
| Copies of replaced files | `~/.config/portyx/.replaced/<time>/`. See [Replaced copies](#replaced-copies). |
| Icon and title cache | `~/Library/Caches/portyx/`. Rebuilt on its own. |

If `config.json` cannot be read, portyx moves it to `config.json.corrupt-<time>` in the same folder, starts with defaults and shows a banner. It never deletes the file.

## Why portyx has its own backup

A general Mac backup often skips `Application Support`. A wipe or a new Mac would lose every shortcut. To-dos survive, because they sync to Reminders.

## Back up

- **Export:** Settings > Backup > Export saves one JSON file. Import loads it. The file holds your whole setup: the config, your theme and your widgets (the rice bundle). It holds no AI token and no to-dos.
- **Automatic backup:** on by default. portyx saves backups in a `backups` folder next to your config (`~/Library/Application Support/portyx/backups`). These stay on this Mac. For a copy that survives a lost Mac, pick a folder in Settings > Backup, best a folder in iCloud Drive. "Use default" there goes back to the default folder. portyx saves a timestamped copy after each change and keeps the newest 20. A change to your theme or a widget also makes a backup, after about 2 seconds, at most once a minute.

Never write a key or a secret in a widget. The widget source travels in every export and every backup file, and a backup folder can be synced.

## The rice bundle

An export and a backup carry `theme.css` and, for each widget, `tile.tsx` and `widget.json`. They carry nothing else from the rice folder.

- The bundle is at most 2 MB. When it is larger, the oldest theme or widget drops first. portyx never splits a widget.
- A file from an older version has no bundle. An import of it leaves your rice folder alone.
- An import or a restore checks every path before it writes. One bad path refuses the whole file, and nothing changes.

What happens when a bundle arrives (an import, or a restore on a new Mac):
- **Widgets start off.** A widget is code. A file must not run code without your click. portyx tells you how many came. Turn each one on in Settings > Widgets, after you look at it. A widget that replaces one of yours also starts off. A widget that you switched off stays off.
- **The theme waits.** portyx asks "A theme came with this setup. Use it?" The theme is not active until you click **Use**. **Discard** deletes it.
- **Your files are kept.** portyx never overwrites a different local file without a copy first.

### Replaced copies

Before portyx replaces a local rice file that has other content, it copies that file to `~/.config/portyx/.replaced/<time>/`, under the same path. When you click **Use** on an incoming theme, the old `theme.css` goes there too. portyx never deletes this folder. Delete old copies by hand when you do not need them.

With a Homebrew install, set the folder in Settings > Backup.

## Move to a new Mac

1. Install portyx on the new Mac.
2. Set the same backup folder in Settings > Backup.
3. A fresh config shows a notice with a **Restore** button. Click it.
4. Answer "Use it?" for the theme, and turn on each widget in Settings > Widgets.

Or use **Import** with an exported file. The steps after the import are the same. A setup with no shortcuts and no pinned servers, but with a theme or a widget, is also backed up.
