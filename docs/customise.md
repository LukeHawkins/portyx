# Customise portyx

You can change portyx in 4 ways. The first three need no code. In the fourth, your AI writes the code.

| Way | Use it to | Needs |
|---|---|---|
| [Edit files](#1-edit-files) | change shortcuts, pinned services and any setting | a text editor |
| [The settings API](#2-the-settings-api) | change a setting from a script or an AI agent | `curl` |
| [Theming](#3-theming) | change colours, glass, corner radius and fonts | a text editor |
| [Widgets](#4-widgets) | add a new tile, or replace any built-in tile | your AI, or a text editor. No clone and no Bun. |

Settings (the gear icon on the dashboard) covers the common cases with no file or code.

This file describes portyx 0.1.1.

**Using an AI?** This file is written for it. Give your AI this file, then say what you want. Prompts, the chat-only route and the undo steps are in [Customise with your AI](with-ai.md).

**Quick recipe for an AI that changes the look (no code, no restart):**
1. Run `mkdir -p ~/.config/portyx`.
2. Write CSS to `~/.config/portyx/theme.css`. Start from [Theming](#3-theming) or from [`examples/themes/`](../examples/themes/README.md).
3. Scope light-theme values under `:root.light`. Keep text contrast at 4.5:1 or better. Use only fonts on the Mac. An accent colour the user picked in Settings beats the theme accent: if the accent does not change, ask the user to pick "Default".
4. The dashboard updates by itself. **Verify the change:** open `http://localhost:5050`, look at it, and check Settings > Background for "Custom theme: active" or an error. Do not report "done" before you do.
5. To undo, delete `theme.css`.

**Quick recipe for an AI that adds or replaces a tile (no clone, no restart):**
1. Run `portyx init`. It makes `~/.config/portyx` and writes the guide `AGENTS.md` into it. Read that guide.
2. Run `portyx widget new <id>`. Edit `widgets/<id>/tile.tsx` and `widgets/<id>/widget.json`. Details are in [Widgets](#4-widgets).
3. Run `portyx check`. It must exit with 0. Then look at the dashboard. The tile shows by itself.
4. To undo, delete the widget folder.

**Ask before you guess.** If the request needs facts you do not have, ask the user. Ask for the 5 web addresses of the links. Ask where a tile should go. Do not invent either.

Common jobs, each with a tested recipe:
[a new tile from your AI](#4-widgets), [replace a tile](#replace-a-built-in-tile), [bigger clock](#make-the-clock-bigger), [hide a tile](#hide-a-tile), [move a tile](#move-a-tile), [add 5 shortcuts to a "Work" category](#add-several-shortcuts-in-one-category), [change the Tab order](#2-the-settings-api).

## 1. Edit files

### Where the files are

| Folder | Default | Env override | Holds |
|---|---|---|---|
| Data folder | `~/Library/Application Support/portyx/` | `PORTYX_CONFIG_DIR` | `config.json` (shortcuts, pinned services, settings), `todos.json`, `history.json`, `ai-token`. A file that portyx could not read is kept here as `config.json.corrupt-<time>`. A live edit that portyx refused is kept as `config.json.rejected-<time>`. |
| Rice folder | `~/.config/portyx/` | `PORTYX_RICE_DIR` | `theme.css` (see [Theming](#3-theming)), `widgets/<id>/` (see [Widgets](#4-widgets)), and the generated guides `AGENTS.md`, `CLAUDE.md` and `widgets/portyx.d.ts`. `brew upgrade` never touches this folder. |

- `config.json` does not exist until portyx first saves something (the welcome card or any change in Settings saves it). Until then portyx uses its defaults. To get a starting file, run this once. Run it only if the file does not exist, because it replaces the file:
  `mkdir -p ~/Library/Application\ Support/portyx && curl -s http://127.0.0.1:5050/api/config > ~/Library/Application\ Support/portyx/config.json`
- The daemon never creates the rice folder at start. Run `portyx init` to make it and write the guides into it. Or run `mkdir -p ~/.config/portyx`, or click Settings > Background > Open folder, which makes it and writes the guides.
- Settings > Background > Open folder opens it in Finder.
- To open the data folder, run `open ~/Library/Application\ Support/portyx`.
- Never edit `ai-token` by hand and never put it in a repo. Use Settings > Advanced > AI backend.

### A full example `config.json`

JSON has no comments. The table after the example explains every field.

```json
{
  "services": [
    {
      "id": "svc-api",
      "port": 3000,
      "autoDiscovered": false,
      "name": "My API",
      "group": "Work",
      "icon": "lucide:Server"
    }
  ],
  "shortcuts": [
    {
      "id": "sc-docs",
      "kind": "url",
      "target": "https://developer.mozilla.org",
      "name": "MDN",
      "iconUrl": "https://developer.mozilla.org/favicon.ico",
      "icon": "si:mdnwebdocs",
      "category": "Reference",
      "pinned": true
    },
    {
      "id": "sc-notes",
      "kind": "app",
      "target": "Notes",
      "category": "Apps",
      "pinned": false
    },
    {
      "id": "sc-assistant",
      "kind": "utility",
      "target": "assistant",
      "category": "Tools",
      "pinned": false
    }
  ],
  "settings": {
    "theme": "dark",
    "showShortcutLabels": true,
    "showClockSweep": true,
    "accentColor": { "accent": "oklch(0.8 0.15 160)", "fg": "oklch(0.15 0.012 265)" },
    "backupDir": "/Users/you/Library/Mobile Documents/com~apple~CloudDocs/portyx-backup",
    "displayName": "Sam",
    "background": { "mode": "gradient", "gradient": "aurora", "color": "#0b0d12", "lightGradient": null },
    "wallpapersDir": null,
    "wallpaper": null,
    "location": { "lat": 51.51, "lon": -0.13, "label": "London", "auto": false },
    "intervals": { "services": 5000, "nowPlaying": 2000, "weather": 900000 },
    "gateway": { "baseUrl": "" },
    "overlayOpacity": 1,
    "searchHistory": true,
    "tabPriority": ["search", "quick-launch", "shortcuts", "controls"],
    "onboarded": true
  }
}
```

The `intervals.nowPlaying` key is kept for compatibility. It has no effect.

**`services[]`** (a pinned local web server)

| Field | Required | Valid values |
|---|---|---|
| `id` | yes | Any non-empty text. Unique in the list. |
| `port` | yes | A whole number from 1 to 65535. Unique in the list. |
| `autoDiscovered` | yes | `true` or `false`. Use `false` for a pin you made. |
| `name` | no | Text of at most 200 characters. It replaces the title portyx finds. |
| `group` | no | Text of at most 200 characters. Services with the same group show in one fold-out. |
| `icon` | no | Text. |

**`shortcuts[]`**

| Field | Required | Valid values |
|---|---|---|
| `id` | yes | Any non-empty text. Unique in the list. |
| `kind` | yes | `"url"`, `"app"` or `"utility"` (the Tool kind in the form). |
| `target` | yes | `url`: an `http` or `https` address. `app`: an app name (`Notes`) or path, not starting with `-`. `utility`: a tool id, `assistant` or `meeting-notes`. |
| `category` | yes | Text of at most 200 characters. Shortcuts with the same category show together. |
| `pinned` | yes | `true` puts the shortcut in the Quick Launch row. |
| `name` | no | Text of at most 200 characters. It replaces the title portyx finds. |
| `iconUrl` | no | An `http` or `https` address of an image. |
| `icon` | no | `si:<slug>` (Simple Icons) or `lucide:<Name>` (Lucide). Letters, digits and `-` only. It beats `iconUrl`. |

**Local addresses.** portyx fetches the title and icon of a website shortcut itself. It does this for a local or private address (such as `http://localhost:3000`) only when you created or edited that shortcut in the dashboard, or through `POST` or `PATCH /api/shortcuts`, during the current daemon run. A shortcut from your file, an import, a restore or an earlier run is fetched only when its host is public. Then set `name` and `icon` yourself. An icon already in the cache survives a restart.

**`settings`**

| Field | Valid values | Default |
|---|---|---|
| `theme` | `"dark"` or `"light"` | `"dark"` |
| `showShortcutLabels` | `true` or `false` | `true` |
| `showClockSweep` | `true` or `false` | `true` |
| `accentColor` | `null`, or `{ "accent", "fg" }`. Each is a CSS colour of at most 64 characters: hex (`#fff`, `#rrggbb`, `#rrggbbaa`), `rgb()`, `rgba()`, `hsl()`, `hsla()` or `oklch()` with plain numbers. `var()`, `url()` and `calc()` are refused. | `null` (black and white) |
| `backupDir` | `null`, or an absolute folder path of 1 to 1024 characters with no `..` | `null` (backup off) |
| `displayName` | Text of at most 200 characters. The name in the clock greeting. | the first word of your macOS full name, else your Mac login name |
| `background.mode` | `"gradient"`, `"color"` or `"image"` | `"gradient"` |
| `background.gradient` | `midnight`, `dusk`, `aurora`, `ember`, `slate` or `mist` | `"midnight"` |
| `background.lightGradient` | `null`, or one of the same 6 names. The gradient to use in the light theme instead of `gradient`. A fresh install sets `"mist"`. Picking a gradient in Settings sets it to `null`. | `"mist"` (fresh install only), else absent |
| `background.color` | `"#rrggbb"` | `"#0b0d12"` |
| `wallpapersDir` | `null`, or an absolute folder path (same rule as `backupDir`) | `null` |
| `wallpaper` | `null`, or a file name inside `wallpapersDir`. It shows only when `background.mode` is `"image"`. | `null` |
| `location` | `lat` from -90 to 90, `lon` from -180 to 180, `label` (text of at most 200 characters; an empty label means no city yet, the fresh-install default), `auto` | no city on a fresh install (empty label): the Weather tile asks for one. A file from an older install keeps London. |
| `location.auto` | `true` looks up your place from your IP address (`ipwho.is`) at each daemon start. `false` keeps `lat` and `lon`. A `location` in the file with no `auto` counts as `false`. | `false` (opt-in) |
| `intervals.services` | 1000 to 300000 (milliseconds) | 5000 |
| `intervals.nowPlaying` | 1000 to 300000 (milliseconds). Kept for compatibility. It has no effect: Now Playing streams. | 2000 |
| `intervals.weather` | 60000 to 21600000 (milliseconds) | 900000 (15 minutes) |
| `gateway.baseUrl` | `""`, or an `https` address, or an `http` address on this Mac only (`127.x`, `localhost`, `[::1]`). Write it **without** `/v1`. `""` means `http://127.0.0.1:8787`. The AI proxy refuses other plain `http` addresses. An import keeps the value on this Mac. A restore brings the value back only when it is empty or on this Mac. Otherwise the restore keeps this Mac's gateway and `restoreNotes` holds `gateway_not_restored`. | `""` |
| `overlayOpacity` | A number from 0 to 2. It sets how dark the cover over the background is. | 1 |
| `searchHistory` | `true` or `false`. `false` also deletes `history.json`. | `true` |
| `onboarded` | `true` or `false`. `false` shows the first-run welcome card once. A file with no `onboarded` counts as `true`. | `false` on a fresh install |
| `disabledWidgets` | A list of at most 24 different widget ids. A widget in the list is off. Settings > Widgets sets it. An import or restore adds the ids of the widgets that arrive. | `[]` |
| `hiddenTiles` | A list of different tile ids to hide, from: `todo`, `localhost`, `quick-launch`, `weather`, `now-playing`, `shortcuts`. The clock card can not be hidden. Settings > Layout sets it. A field that is not there, or `[]`, hides nothing. An import or restore carries it. An id that is not on the list is refused (an import drops it). See [Looks](#looks). | not set (nothing hidden) |
| `tabPriority` | A list of different names from: `search`, `quick-launch`, `shortcuts`, `services`, `todos`, `now-playing`, `controls`. They take the first Tab stops, in this order. The rest follow in page order. `[]` is valid. | `["search", "quick-launch", "shortcuts", "controls"]` |

### Edits apply live

portyx watches the data folder. After you save `config.json`, every open dashboard tab updates in about 0.2 s. You do not restart anything. portyx also re-scans pinned services and shortcuts.

portyx checks your edit with the same rules as an import. A few old values are fixed for you: an interval outside its range moves to the nearest allowed value, a bad `accentColor` becomes `null`, and unknown names in `tabPriority` are dropped. A missing field takes its default. portyx keeps your own `backupDir`, `wallpapersDir` and `gateway` after the same checks as a PATCH. A value that is wrong or unsafe is refused.

### A bad edit

A live edit is all-or-nothing. If the file fails the check, portyx does the following:
1. It keeps the running config. It does not apply any part of your edit.
2. It does not overwrite your file at once. The next write by portyx moves the rejected file aside as `config.json.rejected-<time>` in the same folder.
3. It shows a warning banner on the dashboard (`config_edit_ignored` in the `warnings` of `GET /api/health`). The banner names the first problem.
4. It writes one line to the log: `config.json changed outside the daemon but was ignored (<first problem>)`. The line never holds the file content.

The log is at `~/Library/Logs/portyx/daemon.log` for the launchd install. For the Homebrew install it is at `$(brew --prefix)/var/log/portyx.log`.

A file fails the check when any of these is true:
- It is not valid JSON, or it is not a JSON object.
- It is larger than 1 MB.
- `services`, `shortcuts` or `settings` has the wrong type.
- Any single value breaks a rule in the tables above. One bad shortcut refuses the whole file.

A deleted file is ignored.

Fix the file and save again. portyx tries again at the next save. Check the file first with `python3 -m json.tool ~/Library/Application\ Support/portyx/config.json > /dev/null`.

Warning: the next change that you make in Settings writes the settings in memory to the file. That replaces a file that is still broken on disk. portyx first keeps your broken edit as `config.json.rejected-<time>`.

**A broken file at start.** The same check runs when the daemon starts. A file that is readable but fails the check is not applied: portyx starts with defaults and shows the same banner. If `config.json` is unreadable when the daemon starts, portyx does not delete it. It renames the file to `config.json.corrupt-<time>` in the same folder, starts with defaults, and shows a banner on the dashboard. Copy what you need back from the renamed file. If the data folder cannot be written, the banner says changes are not saved, and a change returns status 503 with `"code": "read_only"`.

Backups hold older copies. See [`CONFIG-BACKUP.md`](../CONFIG-BACKUP.md).

## 2. The settings API

The daemon listens on `http://127.0.0.1:5050` for the launchd install and the Homebrew install. A dev daemon (`bun run dev`) listens on `http://127.0.0.1:37291`.

Rules for every request:
- A request that changes data must send `Content-Type: application/json`.
- Send only the keys you want to change. Nested objects (`background`, `location`, `intervals`, `gateway`) merge field by field.
- Import (`POST /api/config/import`) keeps this Mac's `gateway`, `backupDir` and `wallpapersDir`. A file cannot change them. Only a PATCH or an edit of `config.json` on this Mac can.
- Restore (`POST /api/config/restore`) keeps this Mac's `backupDir` and `wallpapersDir`. It restores the `gateway` from your own backup folder only when the restored gateway is empty or on this Mac (`127.x`, `localhost`, `[::1]`). Otherwise it keeps this Mac's gateway and the answer holds `restoreNotes: ["gateway_not_restored"]`. Backups never hold the AI token. When the restored gateway is not the default and no token is stored, the answer holds `restoreNotes: ["ai_token_not_restored"]`, and the dashboard tells you to reconnect the token in Settings > Advanced > AI backend.
- Exports and backups hold shortcuts, services, settings and the rice bundle (`theme.css` and the widget files). They do not hold to-dos. To-dos sync to Apple Reminders. See [Data and backup](data-and-backup.md).
- A bad value returns status 400 with `{ "error": "...", "code": "validation_failed" }`, and nothing changes. Text fields (names, categories, groups, labels, `displayName`) allow at most 200 characters.
- The change shows in every open tab at once.

Read the whole config:

```bash
curl -s http://127.0.0.1:5050/api/config
```

Change the Tab order (see the list of names in the table above):

```bash
curl -s -X PATCH http://127.0.0.1:5050/api/config \
  -H 'Content-Type: application/json' \
  -d '{"tabPriority":["search","shortcuts","controls"]}'
```

Reset the Tab order to the default:

```bash
curl -s -X PATCH http://127.0.0.1:5050/api/config \
  -H 'Content-Type: application/json' \
  -d '{"tabPriority":["search","quick-launch","shortcuts","controls"]}'
```

Set a gradient or a plain colour as the background:

```bash
curl -s -X PATCH http://127.0.0.1:5050/api/config \
  -H 'Content-Type: application/json' \
  -d '{"background":{"mode":"gradient","gradient":"aurora"}}'

curl -s -X PATCH http://127.0.0.1:5050/api/config \
  -H 'Content-Type: application/json' \
  -d '{"background":{"mode":"color","color":"#1b2b34"}}'
```

Use your own images. Set the folder first. Then list the file names. Then pick one:

```bash
curl -s -X PATCH http://127.0.0.1:5050/api/config \
  -H 'Content-Type: application/json' \
  -d '{"wallpapersDir":"/Users/you/Pictures/wallpapers"}'

curl -s http://127.0.0.1:5050/api/wallpapers      # { "dir", "wallpapers": [...], "error" }

curl -s -X PATCH http://127.0.0.1:5050/api/config \
  -H 'Content-Type: application/json' \
  -d '{"wallpaper":"mountain.jpg","background":{"mode":"image"}}'
```

Turn automatic backup on (an absolute folder path, created if it does not exist), and off:

```bash
curl -s -X PATCH http://127.0.0.1:5050/api/config \
  -H 'Content-Type: application/json' \
  -d '{"backupDir":"/Users/you/Library/Mobile Documents/com~apple~CloudDocs/portyx-backup"}'

curl -s -X PATCH http://127.0.0.1:5050/api/config \
  -H 'Content-Type: application/json' \
  -d '{"backupDir":null}'
```

Turn off the IP lookup and set the place by hand:

```bash
curl -s -X PATCH http://127.0.0.1:5050/api/config \
  -H 'Content-Type: application/json' \
  -d '{"location":{"label":"Prague","lat":50.0755,"lon":14.4378,"auto":false}}'
```

Setting `lat` or `lon` without `auto` also sets `auto` to `false`. The IP lookup is off in a fresh install, so you only need this to turn it off again. To search for a place (this asks the Open-Meteo geocoding service; `q` needs 2 to 100 characters, and the coordinates in the answer are rounded to 2 decimals):

```bash
curl -s 'http://127.0.0.1:5050/api/location/search?q=Prague'
```

To check for problems with the data folder, read `warnings` in the health answer. A `config_recovered` warning means portyx moved an unreadable `config.json` aside. A `config_read_only` warning means it cannot save. A `config_edit_ignored` warning means portyx refused an edit of `config.json` and kept the running config.

```bash
curl -s http://127.0.0.1:5050/api/health
```

Other examples:

```bash
# light theme and an accent colour (use null to go back to black and white)
-d '{"theme":"light","accentColor":{"accent":"oklch(0.45 0.15 160)","fg":"oklch(0.98 0.005 265)"}}'

# refresh the weather every 30 minutes
-d '{"intervals":{"weather":1800000}}'

# point the AI tools at your gateway (no /v1)
-d '{"gateway":{"baseUrl":"http://localhost:8787"}}'
```

Add a shortcut and pin a service. `POST /api/shortcuts` makes the `id` for you. Send `kind`, `target`, `category` and `pinned`. `name` is optional:

```bash
curl -s -X POST http://127.0.0.1:5050/api/shortcuts \
  -H 'Content-Type: application/json' \
  -d '{"kind":"url","target":"https://example.com","category":"Work","pinned":true}'

curl -s -X POST http://127.0.0.1:5050/api/services \
  -H 'Content-Type: application/json' \
  -d '{"port":3000,"name":"My API"}'
```

#### Add several shortcuts in one category

One call adds one shortcut. To add 5 shortcuts to a "Work" category, send 5 calls. Ask the user for the addresses first. This example uses placeholders.

```bash
for site in "Linear|https://linear.app" "Figma|https://www.figma.com" "Notion|https://www.notion.so" "GitHub|https://github.com" "Slack|https://slack.com"; do
  curl -s -X POST http://127.0.0.1:5050/api/shortcuts \
    -H 'Content-Type: application/json' \
    -d "{\"kind\":\"url\",\"target\":\"${site#*|}\",\"name\":\"${site%%|*}\",\"category\":\"Work\",\"pinned\":false}" > /dev/null
done
curl -s http://127.0.0.1:5050/api/shortcuts    # read the list back
```

The shortcuts show together under a "Work" heading in the Shortcuts tile. Set `"pinned": true` on any of them to add it to the Quick Launch row too. portyx fetches each site's icon by itself. This works the same on a Homebrew install and on a clone. No source edit.

Check a change by reading the config back. For example: `curl -s http://127.0.0.1:5050/api/config | python3 -m json.tool | grep -A3 tabPriority`.

Do not put the AI token in a command. Shell history keeps it. Use Settings > Advanced > AI backend.

A request from a script has no `Origin` header, so it passes. If you do send `Origin`, it must be `http://` plus the same host and port as the URL (for example `Origin: http://127.0.0.1:5050` for `http://127.0.0.1:5050`). Any other value gets `403` with `"code": "cross_origin"`. A request from a web page on another site is refused. See [`SECURITY.md`](../SECURITY.md).

## 3. Theming

portyx reads one CSS file, `theme.css`, in the rice folder (`~/.config/portyx/theme.css`). It loads after the built-in styles. An edit shows within a fraction of a second, with no reload. Settings > Background shows "Custom theme: active" or "none", and any error.

To test a theme without touching your own setup, start a second daemon with its own folders: `PORTYX_CONFIG_DIR=/tmp/p/cfg PORTYX_CACHE_DIR=/tmp/p/cache PORTYX_BACKUP_DIR=/tmp/p/bak PORTYX_RICE_DIR=/tmp/p/rice PORTYX_DISABLE_REMINDERS=1 portyx serve --port 5094`. Open `http://127.0.0.1:5094`.

Start from this example. It works in the dark and the light theme.

```css
/* Dark theme (the default). */
:root {
  --accent: oklch(0.8 0.15 160);
  --accent-foreground: oklch(0.15 0.012 265);
  --glass-fill: oklch(0.2 0.03 250 / 0.5);
  --radius: 0.75rem;
}

/* Light theme. Always scope light values under :root.light. */
:root.light {
  --accent: oklch(0.45 0.15 160);
  --accent-foreground: oklch(0.98 0.005 265);
  --glass-fill: oklch(1 0 0 / 0.8);
}
```

**Why `:root.light`.** The built-in light values sit under `.light`. A plain `:root` rule has the same strength, and the theme file loads last, so it wins in the light theme too. Your dark values then replace the light ones, and light mode breaks. `:root.light` is stronger than both, so it wins only in the light theme.

**Accent colour.** A colour you pick in Settings > Accent Colour sets `--accent` and `--accent-foreground` on the page itself. That choice beats the theme file. Pick "Default" in Settings (or set `accentColor` to `null`) to let `theme.css` control the accent.

### Tokens you can change

Tokens come from `apps/web/src/index.css`.

- **Set in both themes** (`:root` for dark, `:root.light` for light): `--background`, `--foreground`, `--muted`, `--muted-foreground`, `--accent`, `--accent-foreground`, `--glass-fill`, `--glass-border`, `--glass-highlight`, `--surface-solid`, `--card`, `--popover`, `--secondary`, `--input`.
- **Set once, safe in both themes** (put them in `:root`): `--destructive`, `--secondary-foreground`, `--popover-foreground`, `--card-foreground`, `--primary`, `--primary-foreground`, `--border`, `--ring`, `--glass-blur`, `--radius`, `--space-bento` (gap between tiles), `--space-page` (outer padding).
- **Fonts:** `--font-sans`, `--font-display`, `--font-mono`.
- Do not override the `--color-*` names. They are internal.
- Keep `--foreground` on `--glass-fill` at a contrast of 4.5:1 or better.

### Other hooks (selectors)

Tokens do not reach everything. Use these selectors for the rest. The theme file loads after the built-in styles, so a plain rule wins. Only an inline style needs `!important`.

| Selector | What it is |
|---|---|
| `[data-background-mode]` | The full-page background. Its colour or gradient is an inline style, so a theme must use `background: ... !important` here. |
| `.wallpaper-scrim` | The dark (or light) cover over the background. Replace its `background` to change it. The built-in light mode rule is more specific, so write both selectors: `.wallpaper-scrim, :root.light .wallpaper-scrim { ... }`. |
| `.glass` | Every tile. Change `box-shadow`, `border` or `backdrop-filter` here. |
| `.clock-time`, `.clock-greeting` | The big clock and the greeting. |
| `.search-bar` | The search form inside the clock card. A stable hook. Hide it with `display: none`. |
| `.controls-strip` | The theme, info and Settings buttons in the corner of the clock card. A stable hook. See the warning under [the quiet page](#hide-a-tile). |
| `.tile-todo`, `.tile-services`, `.tile-pinned`, `.tile-clock`, `.tile-weather`, `.tile-now-playing`, `.tile-shortcuts` | One class for each tile. A widget that replaces a tile has that class too. |
| `.tile-widget`, `.tile-widget-<id>` | Every widget tile, and the tile of one widget (the id is the folder name). See [Widgets](#place-and-size-a-widget). |
| `[data-look]` | An attribute on the page grid (the bento root). Its value is the look: `calm`, `balanced`, `full` or `custom` (any other set of hidden tiles). Use it to style one look only, for example `[data-look="calm"] .clock-time { ... }`. A theme can also override what a look does. |
| `.bento-left`, `.bento-centre`, `.bento-centre-top`, `.bento-right` | The column wrappers. `.bento-right` is `display: contents` until a widget joins the right column. |

- Some small text is faded with a class such as `text-muted-foreground/50`. Its contrast can fall below 4.5:1 even with a good `--muted-foreground`. To keep it at full strength, add `[class*="text-muted-foreground/"] { color: var(--muted-foreground); }`.
- To give a theme one look in both modes, put the same values in `:root, :root.light { ... }` and set `color-scheme: dark` (or `light`) there.
- The Gmail fallback icon (a white "G" on green) has a fixed colour. A theme cannot change it.
- Ready-made themes (`terminal`, `paper`, `neon`, `arctic`, `mono`, `sunset`, `forest`) are in [`examples/themes/`](../examples/themes/README.md). Copy one as a start.

### Make the clock bigger

Add this to `theme.css`. It works in the dark and the light theme, so it needs no `:root.light` twin. It needs no `!important` and no source edit.

```css
.clock-time { font-size: clamp(5rem, min(14vw, 20vh), 12rem); }
```

The built-in size is `clamp(4.5rem, 11vw, 8.5rem)`, at most 136 px. The rule above gives 180 px in a 1440 by 900 window and 144 px in a 1280 by 720 window. The `20vh` part ties the size to the window height. A fixed large size crowds the search bar on a short window, because your rule also replaces the built-in compact size. To shrink the clock, lower the numbers. The greeting is `.clock-greeting`.

**Check the size.** Open `http://localhost:5050` and look at the clock. To read the number, run `getComputedStyle(document.querySelector('.clock-time')).fontSize` in the page console (it prints `180px` at 1440 by 900). A screenshot of the page is also a valid check. **To undo,** delete the rule.

### Looks

portyx has 3 looks. A look is a named set of hidden tiles. Pick one in Settings > Layout, or send one `PATCH`. The setting is `hiddenTiles` (see [The settings API](#2-the-settings-api)).

| Look | What you see | Command |
|---|---|---|
| Calm | The greeting, the time and the date on the background. Nothing else at rest. The search bar and the corner buttons show when you move the pointer or press Tab. | `curl -s -X PATCH http://127.0.0.1:5050/api/config -H 'Content-Type: application/json' -d '{"hiddenTiles":["todo","localhost","quick-launch","weather","now-playing","shortcuts"]}'` |
| Balanced | To do, the clock card, Weather and Shortcuts. | `curl -s -X PATCH http://127.0.0.1:5050/api/config -H 'Content-Type: application/json' -d '{"hiddenTiles":["localhost","now-playing","quick-launch"]}'` |
| Full | Every tile. This is the default for an existing install. | `curl -s -X PATCH http://127.0.0.1:5050/api/config -H 'Content-Type: application/json' -d '{"hiddenTiles":[]}'` |

Balanced is the pre-selected look in the welcome card. A config with no `hiddenTiles` field shows the Full look. Any other set of tiles is the Custom look. A hidden tile is not drawn, stops its data requests and skips the Tab key, except that search still lists local servers. A widget that replaces a hidden tile is hidden too. A widget that joins a column always shows.

### Hide a tile

Use the setting first: Settings > Layout has one switch for each tile. An AI sends `{"hiddenTiles":["weather"]}` with the PATCH above. The clock card can not be switched off. A tile hidden with the setting is not drawn and stops its data requests, except that search still lists local servers.

Use `theme.css` only when you need more, for example to hide the tile at one screen size. Each tile has a class: `.tile-pinned` (Quick Launch), `.tile-clock`, `.tile-weather`, `.tile-now-playing`, `.tile-todo`, `.tile-services` (Localhost) and `.tile-shortcuts`.

```css
.tile-weather { display: none; }
```

The tile that stays does not stretch by itself. Add the line for the tile you hid:

| You hid | Add this so the rest fills the space |
|---|---|
| `.tile-weather` or `.tile-now-playing` | `.bento-centre-top { grid-template-columns: minmax(0, 1fr); }` |
| `.tile-todo` or `.tile-services` | `.bento-left { grid-template-rows: minmax(0, 1fr); }` |
| `.tile-pinned` | `.bento-centre { grid-template-rows: minmax(0, 1fr) auto; }` |
| `.tile-shortcuts` | Nothing. The right column stays empty. |

A hidden tile skips the Tab key, because a tile with `display: none` cannot take focus. A tile hidden with CSS is hidden, not removed: it still loads its data, so the weather request still runs. A tile hidden with the setting does not load. Hiding `.tile-clock` hides the whole clock card, with its search bar and the Settings button: see the warning below. To change only the clock face, [replace it with a widget](#replace-a-built-in-tile).

**A quiet page with only the clock.** This is the look in `docs/screenshots/quiet.jpg`: the greeting, the clock and the date on the background, with no card, no search bar, no corner buttons and no tick marks. Put this in `theme.css`:

```css
.tile-pinned, .tile-weather, .tile-now-playing,
.tile-todo, .tile-services, .tile-shortcuts { display: none; }
.bento-centre { grid-template-rows: auto; align-content: center; }

/* Take the card away from the clock */
.tile-clock { background: transparent; border-color: transparent; box-shadow: none; backdrop-filter: none; -webkit-backdrop-filter: none; }
.tile-clock::before, .tile-clock::after { display: none; }
.tile-clock .search-bar, .tile-clock .controls-strip { display: none; }
```

The tick marks around the clock are a setting, not CSS. Turn them off in Settings > Effects > Clock sweep, or send `curl -s -X PATCH http://127.0.0.1:5050/api/config -H 'Content-Type: application/json' -d '{"showClockSweep":false}'`. Tested on a built binary: the search form and the corner buttons compute to `display: none`, and the page matches the screenshot.

**Warning.** `.controls-strip` holds the Settings button. With it hidden, you cannot open Settings from the page, and `⌘K` has nothing to focus, because the search bar is hidden too. There is no other keyboard shortcut for Settings. To get back, delete or move `~/.config/portyx/theme.css` (`mv ~/.config/portyx/theme.css ~/theme.css.bak`), or remove the `.controls-strip` rule. To keep Settings reachable, leave `.controls-strip` out of the rule. The clock card then keeps its three buttons.

To bring a tile back, delete its line.

### Move a tile

On a wide window (above 1100 px) the page is 3 columns: the left rail (`.bento-left`: To do over Localhost), the centre (`.bento-centre`: Quick Launch, clock, then Weather beside Now Playing) and the Shortcuts tile. You can reorder things that sit side by side in `theme.css` with `order`. Two tested examples:

```css
/* Swap the left and right columns. Wide windows only. The first line is for the case
   with no widget in the right column: then Shortcuts sits straight in the page grid. */
@media (min-width: 68.8rem) {
  .bento-right:not([data-widgets]) .tile-shortcuts { order: 1; }
  .bento-centre   { order: 2; }
  .bento-left     { order: 3; }
}

/* Put Now Playing on the left and Weather on the right. Wide windows only. */
@media (min-width: 68.8rem) {
  .tile-weather { order: 2; }
}
```

**Ask the user where the tile should go** before you write anything. "Move the weather tile" has no single answer.

#### Move a tile to another column (still `theme.css` only)

`order` only reorders tiles that share a wrapper. To move a tile across columns, turn the column wrappers into `display: contents`. The tiles then sit straight in the page grid, and you place each one with `grid-column` and `grid-row`. This example puts Weather in the left rail, under Localhost, and gives Now Playing the whole row under the clock:

```css
@media (min-width: 68.8rem) {
  .bento-left, .bento-centre, .bento-centre-top,
  .bento-right, .bento-right[data-widgets] { display: contents; }
  .bento { grid-template-rows: auto minmax(0, 1fr) minmax(0, 1fr) auto; }
  .tile-pinned      { grid-column: 2; grid-row: 1; }
  .tile-clock       { grid-column: 2; grid-row: 2 / 4; }
  .tile-now-playing { grid-column: 2; grid-row: 4; }
  .tile-todo        { grid-column: 1; grid-row: 1 / 3; }
  .tile-services    { grid-column: 1; grid-row: 3; }
  .tile-weather     { grid-column: 1; grid-row: 4; }
  .tile-shortcuts   { grid-column: 3; grid-row: 1 / -1; }
}
```

**To undo,** delete the whole block. The built-in layout returns at once. This is tested at 1440 by 900. List every tile and every [widget](#place-and-size-a-widget) in the block. A tile you leave out takes a free cell.

**Why `.bento-right[data-widgets]`.** The right column wrapper is `display: contents` by itself. When a widget joins that column, portyx sets `data-widgets` on it and it becomes a box (a column that scrolls). A theme must turn that box into `display: contents` too, or the tiles in that column stay inside it and ignore `grid-column`. Columns are 1, 2 and 3 from the left, and the middle column is the wide one.

A second target, tested the same way: Weather in the right column, under Shortcuts, with Localhost taking the full left column below To do.

```css
@media (min-width: 68.8rem) {
  .bento-left, .bento-centre, .bento-centre-top,
  .bento-right, .bento-right[data-widgets] { display: contents; }
  .bento { grid-template-rows: auto minmax(0, 1fr) minmax(0, 1fr) auto; }
  .tile-pinned      { grid-column: 2; grid-row: 1; }
  .tile-clock       { grid-column: 2; grid-row: 2 / 4; }
  .tile-now-playing { grid-column: 2; grid-row: 4; }
  .tile-todo        { grid-column: 1; grid-row: 1 / 3; }
  .tile-services    { grid-column: 1; grid-row: 3 / 5; }
  .tile-shortcuts   { grid-column: 3; grid-row: 1 / 4; }
  .tile-weather     { grid-column: 3; grid-row: 4; }
}
```

Moving a tile does not change the Tab order. That is the `tabPriority` setting.

#### Tablet and phone widths

The block above leaves tablet (801 to 1100 px) and phone (800 px and below) alone, because it sits in a `min-width: 68.8rem` query. A 1024 px laptop uses the tablet layout, so test it there too. Those widths use their own `order` lists in `apps/web/src/index.css`. A theme can override them with the same selectors. These two overrides are tested at 1000 px and 600 px wide. They put Weather and Now Playing at the top:

```css
@media (50.0625rem <= width <= 68.75rem) {
  .tile-weather, .tile-now-playing { order: 0; }
}
@media (max-width: 50rem) {
  .bento-centre-top { order: 0; }   /* the Weather and Now Playing pair */
}
```

**A tablet or small laptop in 3 columns.** The built-in tablet layout has 2 columns and the page scrolls. To get 3 columns that fit one screen, flatten the wrappers and place each tile. This block is tested at 1024 by 768 and at 1440 by 900 (at 1440 it changes nothing). Each rule has `order: 0`, because the built-in tablet rules set an `order`.

```css
@media (50.0625rem <= width <= 68.75rem) {
  :root { --space-bento: 0.75rem; --space-page: 1rem; }
  .bento-left, .bento-centre, .bento-centre-top,
  .bento-right, .bento-right[data-widgets] { display: contents; }
  .bento {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr) minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr) minmax(0, 1fr) auto;
    height: 100dvh;
  }
  .tile-shortcuts   { grid-column: 1; grid-row: 1 / -1; order: 0; }
  .tile-pinned      { grid-column: 2; grid-row: 1; order: 0; }
  .tile-clock       { grid-column: 2; grid-row: 2 / 4; order: 0; }
  .tile-weather     { grid-column: 2; grid-row: 4; order: 0; }
  .tile-todo        { grid-column: 3; grid-row: 1 / 3; order: 0; }
  .tile-services    { grid-column: 3; grid-row: 3; order: 0; }
  .tile-now-playing { grid-column: 3; grid-row: 4; order: 0; }
}
```

List every tile and every [widget](#place-and-size-a-widget) in the block. A tile you leave out takes a free cell. For a widget, add a line such as `.tile-widget-crypto { grid-column: 1; grid-row: 4; max-height: none; order: 0; }`. Then end the Shortcuts rows above that row, for example `grid-row: 1 / 4`. To undo, delete the whole block.

On a phone the Weather and Now Playing pair is one block (`.bento-centre-top`). It moves as one. To move a tile to a place a theme cannot reach, for example into a new wrapper, make a **source edit** in a clone ([core work](#a-new-built-in-tile-core-work-needs-a-clone)). Move its `TileBoundary` block in `apps/web/src/components/dashboard.tsx`, then adjust the `.bento-*` rules in `apps/web/src/index.css`.

The Tab order is a separate setting (`tabPriority`, see [The settings API](#2-the-settings-api)). Moving a tile does not change it.

### What the page security policy blocks

The dashboard allows styles, fonts and images only from its own address. So in `theme.css`:
- Do not use `@import url(https://...)`.
- Do not use a remote font file (`@font-face` with an `https://` source) or a remote image in `url(...)`.
- Use fonts that are already on your Mac, for example `--font-sans: "Avenir Next", system-ui, sans-serif;`.
- A `data:` image works for pictures. A `data:` font does not.

The file must be a regular file of at most 256 KB. A larger file, a folder or an unreadable file gives no theme, and Settings shows the error.

## 4. Widgets

A widget is a tile that you write. It is one folder in your rice folder. You need no clone, no Bun and no build. A Homebrew install runs widgets, and `brew upgrade` never touches them. Each widget runs in its own sandbox: see [The sandbox](#the-sandbox).

**The fast way: ask your AI.** Open `~/.config/portyx` in your AI tool. Say what you want:

```text
Make me a tile that shows the Bitcoin price.
```

The AI reads the generated `AGENTS.md` in that folder. It writes the widget folder. The tile shows on your dashboard in about 1 second. Prompts are in [Customise with your AI](with-ai.md#widget-prompts).

Three ready widgets are in [`examples/widgets`](../examples/widgets/README.md): a coin price, a focus timer that replaces Now Playing, and a countdown.

**Without an AI:** run `portyx widget new <id>`. It makes the folder with a working starter tile.

### The files

```text
~/.config/portyx/
  AGENTS.md            generated guide for your AI
  CLAUDE.md            generated, imports AGENTS.md
  theme.css            your theme (optional)
  widgets/
    portyx.d.ts        generated kit types for your editor
    crypto/            one folder for each widget: the folder name is the id
      tile.tsx         the tile: a default-exported React component
      widget.json      the manifest
```

- The id is the folder name: lowercase letters, digits and dashes. It starts with a letter and has at most 40 characters. A folder with another name is listed with an error.
- `portyx init` makes the rice folder and writes the three generated files. `portyx widget new <id>` and Settings > Background > Open folder write them too. The daemon also refreshes them at start when the folder exists.
- Each generated file starts with a marker line. portyx rewrites a file only while that line stays. To keep your own edits, delete the first line.
- portyx loads at most 24 widgets. A file `tile.tsx` or `widget.json` is at most 256 KB.
- The installed binary compiles the widget itself. A change to either file shows on the dashboard in about 1 second.

### widget.json (the manifest)

```json
{
  "title": "Bitcoin",
  "icon": "si:bitcoin",
  "slot": "right",
  "hosts": ["api.coingecko.com"]
}
```

| Field | Rule |
|---|---|
| `title` | Required. Text of 1 to 40 characters. It shows in the tile header and in Settings. |
| `icon` | Optional. `lucide:<Name>` (a Lucide name in PascalCase, such as `lucide:Cloud`) or `si:<slug>` (a Simple Icons slug, such as `si:bitcoin`). An unknown name shows no icon. |
| `slot` | Optional. `"left"`, `"centre"` or `"right"`. The column the tile joins, at the end. Default `"right"`. It has no effect when `replaces` is set. |
| `replaces` | Optional. One of `clock`, `todo`, `localhost`, `quick-launch`, `weather`, `now-playing`, `shortcuts`. The built-in tile is then not shown, and the widget takes its place. |
| `hosts` | Optional. The exact HTTPS host names the widget may read through the portyx proxy. Default: none. |

Any other key is an error, so a typo shows at once. `hosts` takes a lower-case name such as `api.coingecko.com`. It takes no port, no path, no wildcard and no IP address.

### tile.tsx (the kit)

The dashboard draws the glass card and the header. Your component draws the body only. A widget may import only `react`, `react/jsx-runtime` and `portyx`. Any other import is an error, and so is a dynamic `import()`. You do not need to import React for JSX. The `react` import gives a small React-compatible runtime, so only some React names exist: see [React names that work](#react-names-that-work).

```tsx
import { Stat, Muted, useFetchJson, type WidgetProps } from "portyx";

type Price = { bitcoin: { usd: number } };

export default function Tile(props: WidgetProps) {
  const { data, error, loading } = useFetchJson<Price>(
    "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd",
    { every: 60 },
  );
  if (data) return <Stat label={props.title} value={`$${data.bitcoin.usd.toLocaleString()}`} sub={error ? "Refresh failed, old value" : "USD"} />;
  if (error) return <Muted>{error}</Muted>;
  if (loading) return <Muted>Loading</Muted>;
  return null;
}
```

| Export of `portyx` | What it is |
|---|---|
| `WidgetProps` | The props of your component: `{ id: string; title: string }`. |
| `Stat({ label, value, sub? })` | One big value with a label above it and an optional line below. |
| `List({ items })` | Rows. Each item is `{ label: string; value?: string; href?: string }`. An `http` or `https` `href` opens in a new tab. |
| `Button({ onClick, children })` | A button in the style of the Settings buttons. |
| `Muted({ children })` | Quiet text for loading, empty and error states. |
| `useFetchJson<T>(url, options?)` | Reads JSON through the proxy. It returns `{ data, error, loading, refresh }`. `options.every` is the refresh time in seconds (minimum 15). |
| `useInterval(fn, ms)` | Runs `fn` every `ms` milliseconds. It pauses while the tab is hidden. |
| `useNow(everyMs = 1000)` | The current `Date`, updated every `everyMs` milliseconds. |

Rules for a good tile:
- After a failed refresh, `data` keeps the last good value and `error` is set. Keep the value on screen and show the error as a note.
- Never build the URL from `Date.now()` or a random value. A new URL on each render fetches again on each render.
- Style your own markup with the inline `style` prop and the theme tokens only, such as `var(--foreground)`, `var(--muted-foreground)`, `var(--accent)`, `var(--border)` and `var(--font-display)`. Never write a hex or `rgb` colour. The themes and the light mode change the tokens. [The tokens a widget receives](#the-tokens-a-widget-receives) lists them.
- Do not use Tailwind classes or `className`. The frame has no stylesheet that a widget can extend.
- React state resets when the file reloads and when the page loads. `localStorage` is not available in the sandbox, so a widget cannot save a value. Read the data again with `useFetchJson`, or keep a setting in a constant at the top of `tile.tsx`.
- Show a picture with inline SVG or a `data:` URL. A remote image does not load.
- Never put a key, a token or a secret in a widget. It travels in exports and backups.

The file `widgets/portyx.d.ts` holds the types of the kit. An editor can flag JSX in `tile.tsx` because the folder has no React types. Ignore that flag: `portyx check` is the test.

### The sandbox

Every widget runs in its own sandboxed frame, not in the dashboard page. The frame has an opaque origin and a strict Content-Security-Policy. A widget **cannot**:
- Touch the dashboard page, its storage, the cookies, the settings, the local API or any other widget.
- Use the network directly. The CSP blocks `fetch`, `XMLHttpRequest`, `WebSocket`, web images, fonts and forms.
- Load a remote image, font or script. Only `data:` images load.
- Use `localStorage` or cookies.
- Open a window, or load a URL of its choice in the dashboard tab.

A widget **can**:
- Read JSON through the proxy, from the hosts in its `hosts` list only (`useFetchJson`).
- Report its height, so the tile fits the content.
- Open an `http` or `https` link in a new tab, only on a click inside that widget, at most 1 tab for each click. Use an item with an `href` in `List`.
- Receive the theme tokens, so it matches the active theme.

The sandbox has limits. A widget:
- Can still send small amounts of data to any host, by WebRTC (STUN and TURN) or by `<link rel=preconnect>` and `<link rel=dns-prefetch>`. The CSP does not cover these in WebKit. The runtime removes these APIs as a best effort. A determined widget can get round that.
- Can move the dashboard tab back or forward in its history. The runtime blocks this as a best effort. A widget cannot load a URL of its choice in the tab.
- Freezes the whole dashboard tab while a loop runs, because the frames share the thread of the page. To recover, set `PORTYX_WIDGETS=off`, add the id to `disabledWidgets` in `config.json`, or delete the widget folder.
- Can count the other widget frames and post messages to them. It cannot read them, navigate them or speak for their id.
- Holds no folder path or user name in its compiled code. An import with attributes (`with { type: ... }`) is refused.

The widget talks to the page only through this narrow bridge. [`SECURITY.md`](../SECURITY.md#what-a-widget-can-and-cannot-do) has the full model and its limits. `theme.css` does not reach inside a widget except through the tokens. It still sizes and places the tile from outside, as for any tile.

### React names that work

The frame runs Preact through `preact/compat`, not React. A widget may import only these names from `react`:

- Hooks: `useCallback`, `useContext`, `useDebugValue`, `useDeferredValue`, `useEffect`, `useId`, `useImperativeHandle`, `useInsertionEffect`, `useLayoutEffect`, `useMemo`, `useReducer`, `useRef`, `useState`, `useSyncExternalStore`, `useTransition`.
- Other names: `Children`, `Component`, `Fragment`, `PureComponent`, `StrictMode`, `cloneElement`, `createContext`, `createElement`, `createRef`, `forwardRef`, `isValidElement`, `memo`, `startTransition`, `version`.

Any other name fails at compile time with "react has no export X in portyx widgets". Examples are `useActionState`, `useOptimistic` and `Suspense`. `portyx check` shows this error. The list is `WIDGET_REACT_NAMES` in `packages/shared/src/widgets.ts`.

### The tokens a widget receives

The page sends these computed values into each frame. The runtime sets them as CSS variables, and they follow the theme and the light mode:

`--background`, `--foreground`, `--muted-foreground`, `--accent`, `--accent-foreground`, `--border`, `--glass-fill`, `--destructive`, `--radius`, `--font-sans`, `--font-display`, `--font-mono`.

No other token reaches a widget. The frame is transparent, so the tile card shows through. A widget styles its own markup with the inline `style` prop and `var(--...)`. The kit parts do the same.

### Read outside data: the proxy and `hosts`

A widget does not call the network: its frame has none. `useFetchJson` asks the dashboard page, the page asks the portyx daemon, and the daemon reads the URL for the widget. The daemon does this only when all of these are true:
- The widget is on.
- The URL host is in the `hosts` list of its manifest (exact match).
- The URL is `https:`, with no user name, no password and no custom port.
- Every address of the host is public.

The answer is JSON or text, at most 1 MB, with a 10 second timeout. The call is GET only. The daemon sends no cookie and no `Authorization` header. An API therefore sees an anonymous caller, and its anonymous limit applies. GitHub, for example, allows 60 requests per hour for each IP address. Use a long `every` for such an API, for example 3600. When a read fails, `error` is one plain sentence, for example "The data could not be loaded (status 404)." Show it as it is. Each widget has a rate limit. A call over the limit gets status 429 with the code `rate_limited`. Use `every: 60` or more for a free API. [`SECURITY.md`](../SECURITY.md) lists every rule.

Each host in `hosts` is an outside request that the widget makes. Tell the user which hosts a widget reads.

### Replace a built-in tile

Set `"replaces"` in `widget.json`. The built-in tile is not shown, and the widget takes its grid cell.

```json
{ "title": "Focus", "icon": "lucide:Timer", "replaces": "now-playing" }
```

- A widget that replaces `clock` swaps only the clock face: the greeting, the time and the date. The widget draws all three itself. The card stays, with its search bar and its controls strip (the Settings button). A widget can never lock you out of Settings. This widget has no header: its body fills the face.
- Two widgets with the same `replaces` value: the first folder name in alphabetical order wins. The other one gets an error and shows in its `slot`.
- A replacing widget has the classes of the tile it replaced. A rule on `.tile-weather` also styles a widget that replaces the weather tile. A rule that hides `.tile-weather` also hides that widget.
- A replacing widget fills the cell of the old tile, and the cell is small. Now Playing is about 14rem wide at 1100 px. A theme can change the size. The header and the padding take about 5rem of the height. Design a compact body.
- The frame of a replacing widget is as tall as the content that the widget reports. It grows to fit that content, up to 40% of the window height. The cell clips more than that.
- So `height: 100%` and `flex: 1` inside the widget give a height of 0. Give the content a real size.
- Inside the frame, `vw` is the width of the frame, not of the window. Size by width, for example `width: min(19rem, 55vw)`. Then the height follows the width.

| `replaces` value | The class it inherits |
|---|---|
| `clock` | `.tile-clock` |
| `todo` | `.tile-todo` |
| `localhost` | `.tile-services` |
| `quick-launch` | `.tile-pinned` |
| `weather` | `.tile-weather` |
| `now-playing` | `.tile-now-playing` |
| `shortcuts` | `.tile-shortcuts` |

### Place and size a widget

Every widget tile has the classes `tile-widget` and `tile-widget-<id>`. Use them in `theme.css` like any other tile hook. A rule on `.tile-widget-<id>` wins over the built-in slot rules for `order`, `max-height`, `grid-column` and `grid-row`.

```css
.tile-widget-crypto { min-height: 12rem; }
@media (max-width: 50rem) {
  .tile-widget-crypto { order: -1; }   /* first on a phone */
}
```

How a widget that replaces nothing is placed:
- On a wide window (above 1100 px) it joins the end of its column: below To do and Localhost (`left`), below the Weather and Now Playing row (`centre`), or below Shortcuts (`right`). Several widgets in one column keep alphabetical order of their ids.
- On a wide window it is at most the smaller of 24rem and 35% of the window height. Its body scrolls. To change that, set `max-height` on `.tile-widget-<id>`.
- A column that holds widgets sizes each tile by the tile, not by its place in the column. To do, Localhost, the clock and Shortcuts share the free height and keep a minimum height (9rem, the clock 14rem when a widget replaces its face, Shortcuts 14rem). Every other tile takes the height of its content, and a widget stops at its cap. The column scrolls when everything does not fit. So `order` in `theme.css` moves a tile in a column and never squashes it. The `grid-template-rows` lines in [Hide a tile](#hide-a-tile) are not needed in a column that holds widgets: the tiles that stay fill the space by themselves. They do no harm.
- On a tablet or a phone the widgets come after the built-in tiles.

**Move tiles and widgets across columns.** The right column sits in a wrapper, `.bento-right`. It is `display: contents` while no widget joins that column. A widget in the `right` slot makes it a column of its own, and the Shortcuts tile is no longer a direct child of the page grid. The flattening rule turns every wrapper back into `display: contents`, so name `.bento-right[data-widgets]` too: it is the safe form. Add every wrapper to the rule from [Move a tile to another column](#move-a-tile-to-another-column-still-themecss-only), then place each widget with `grid-column` and `grid-row`:

```css
@media (min-width: 68.8rem) {
  .bento-left, .bento-centre, .bento-centre-top,
  .bento-right, .bento-right[data-widgets] { display: contents; }
  .tile-widget-crypto { grid-column: 3; grid-row: 4; max-height: none; }
}
```

List every tile and every widget in the block. A tile that you leave out takes a free cell.

### Turn a widget on or off

Settings > Widgets lists every widget with a switch. The switch saves the widget id in `settings.disabledWidgets` (at most 24 ids). An off widget is not shown and does not run. The same page shows the widgets folder and the error of a widget that cannot load.

### Test a widget and read its errors

Run `portyx check`. It compiles every widget in the rice folder (a forbidden import or an unknown React name fails here) and checks each `widget.json`. It prints one line for each widget: `ok`, `warn` or `error`. It exits with 0 only when every widget passes. A folder with no widgets passes. It warns when a tile looks like it holds a secret, and a warning does not fail the check. It does not type-check a tile and does not run it.

`portyx check` cannot see layout. It passes when a tile is clipped. Look at the page, or at a screenshot, at about 1440 by 900 and at 1024 by 768. A 1024 px laptop uses the tablet layout. Check that every tile shows fully and that the page does not scroll by mistake.

An error shows in 3 places: in the tile, in Settings > Widgets and in `portyx check`. A widget that fails does not stop the rest of the dashboard.

| Problem | What you see |
|---|---|
| A manifest error (bad JSON, an unknown key, a bad value) | The tile shows "This widget has a problem." and the reason. |
| A compile error (a syntax error, a forbidden import, no default export) | The same card, with the line and the reason. |
| An error while it renders | The same card with a Retry button, inside the tile. The header and the other tiles stay. Save the fixed file and the tile recovers. |
| A frame that does not start | After 10 seconds the tile shows "The widget did not start. Check tile.tsx for an error." |
| A read that fails | `useFetchJson` returns `error`, one plain sentence such as "The data could not be loaded (status 404)." The widget decides what to show. |

### Export, import and backup

Exports and backups carry your whole setup: the config, `theme.css` and the widget files (`tile.tsx` and `widget.json`). They never carry the generated guides. Details are in [Data and backup](data-and-backup.md).

- **Widgets that arrive by import or restore start off.** A widget is code. A file must not run code without your click. portyx tells you how many came, and you turn each one on in Settings > Widgets.
- **A theme that arrives waits.** portyx shows "A theme came with this setup. Use it?" with **Use** and **Discard**. Until you choose, the old theme stays.
- A local file that an import or restore replaces is first copied to `~/.config/portyx/.replaced/<time>/`.

### Safety

A widget is code that you chose to run. It runs in its own sandboxed frame, so it cannot touch the dashboard page, its storage, the settings, the local API or other widgets. It reads outside data only through the proxy, from its `hosts`. See [The sandbox](#the-sandbox).

The sandbox has limits. A widget can still use CPU, draw misleading text inside its own tile, send data to a host that it lists, and send small amounts of data to any host by WebRTC or link preconnect. A loop in a widget freezes the dashboard tab (recover with `PORTYX_WIDGETS=off`). Add only widgets that you wrote or that you trust, and read a widget before you turn it on. A widget that arrives by import or restore starts off. Read [What a widget can and cannot do](../SECURITY.md#what-a-widget-can-and-cannot-do).

### A new built-in tile (core work, needs a clone)

This part is for a change to portyx itself. A user widget does not need it. A built-in tile needs code in 3 places: the daemon, the shared types and the dashboard. A Homebrew install has no source tree, so work in a clone:

```bash
brew install oven-sh/bun/bun media-control
git clone https://github.com/LukeHawkins/portyx.git
cd portyx
bun install
bun run dev        # live reload: open http://localhost:37293
```

To run your build as the new tab, stop the Homebrew service (`brew services stop portyx`) and run `bash ops/install.sh`. Both use port 5050. See [Build from source](install-from-source.md). Your config and theme files stay the same.

Copy the weather tile. It has every part. Do these in order:

1. **Shared type.** Add `packages/shared/src/<name>.ts`. Export it from `packages/shared/src/index.ts`. Add its event to the union in `packages/shared/src/events.ts`.
2. **Daemon service.** Add `apps/daemon/src/services/<name>-service.ts`, as `weather-service.ts` does. It polls on an interval, keeps the last good reply and pushes it over SSE. Add a fetch timeout and check the shape of every reply. Export it from `services/index.ts`.
3. **Daemon wiring.** Add the route in `apps/daemon/src/routes/<name>.ts` and export it from `routes/index.ts`. Mount it in `apps/daemon/src/app.ts`. Create the service there (like `export const weather`). Start it in `apps/daemon/src/index.ts`. Send its first snapshot to a new browser in `apps/daemon/src/routes/events.ts`.
4. **Tile.** Add `apps/web/src/components/tiles/<name>-tile.tsx` and a test beside it. Map the event to a query key in `apps/web/src/hooks/use-daemon-events.ts`.
5. **Dashboard.** Edit `apps/web/src/components/dashboard.tsx`. That shows the tile for every user. Do these 5 things:
   - Add an index constant for the tile (next to `WEATHER`) and a `Memo` wrapper (`memo(YourTile)`).
   - Add its query to `QUERIES`, and add its flag to the `useQueries` destructure and to the `useReveal([...])` list. Keep the same order in all 3 places. The tile reveals when its own query settles.
   - Increase the `length` of `DELAY_STYLES` by 1.
   - Place the tile in the JSX inside a `TileBoundary` with a `tile-<name>` class. Spread `tile(INDEX, "tile-<name>")` on the tile (it adds the reveal class and delay).
   - Place it in the grid. The rails and the centre stack are `.bento-left`, `.bento-centre` and `.bento-centre-top` in `apps/web/src/index.css`. Add its `tile-<name>` class to the `order` lists in the tablet and mobile `@media` blocks of that file. Without it, the tile has no place on a small screen.
6. **A setting for your tile (only if it needs one).** Add the field to `Settings` and `SettingsPatch` in `packages/shared/src/config.ts`. Add its default and merge in `apps/daemon/src/services/config-store.ts` (`defaultConfig`, `withDefaults`, `mergeSettings`). Add its check to `validateSettingsPatch` in `apps/daemon/src/routes/config-validation.ts`. Add its name to `SETTINGS_KEYS` in `apps/daemon/src/routes/config-import-validation.ts`, so export and import keep it. Add a Settings section in `apps/web/src/components/`.
7. **Keyboard.** To give the tile a Tab stop, add its name to `TAB_TARGETS` in `packages/shared/src/keyboard.ts`. Add its label in `apps/web/src/components/settings-keyboard-section.tsx`. Call `useTabIndex(target)` in the tile. Never write a fixed `tabIndex`.
8. **Outside API.** Prefer one with no key. Use HTTPS. Poll no faster than the API allows. A key goes in `.env.local`, never in a `VITE_` name, and you add it to `.env.example` with no value. List the new host in [Privacy](privacy.md), section "What leaves your Mac".

Check your work with `bun run typecheck` and `bun run test`. [`AGENTS.md`](../AGENTS.md) has the rules an AI agent must follow.
