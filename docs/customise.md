# Customise portyx

You can change portyx in 4 ways. Each one needs less code than the next.

| Way | Use it to | Needs |
|---|---|---|
| [Edit files](#1-edit-files) | change shortcuts, pinned services and any setting | a text editor |
| [The settings API](#2-the-settings-api) | change a setting from a script or an AI agent | `curl` |
| [Theming](#3-theming) | change colours, glass, corner radius and fonts | a text editor |
| [Widgets](#4-widgets) | add a new tile | the source code, Bun, TypeScript |

Settings (the gear icon on the dashboard) covers the common cases with no file or code.

This file describes portyx 0.1.0.

**Using an AI?** This file is written for it. Give your AI this file, then say what you want. Prompts, the chat-only route and the undo steps are in [Customise with your AI](with-ai.md).

**Quick recipe for an AI that changes the look (no code, no restart):**
1. Run `mkdir -p ~/.config/portyx`.
2. Write CSS to `~/.config/portyx/theme.css`. Start from [Theming](#3-theming) or from [`examples/themes/`](../examples/themes/README.md).
3. Scope light-theme values under `:root.light`. Keep text contrast at 4.5:1 or better. Use only fonts on the Mac. An accent colour the user picked in Settings beats the theme accent: if the accent does not change, ask the user to pick "Default".
4. The dashboard updates by itself. **Verify the change:** open `http://localhost:5050`, look at it, and check Settings > Background for "Custom theme: active" or an error. Do not report "done" before you do.
5. To undo, delete `theme.css`.

**Ask before you guess.** If the request needs facts you do not have, ask the user. Ask for the 5 web addresses of the links. Ask where a tile should go. Do not invent either.

Common jobs, each with a tested recipe:
[bigger clock](#make-the-clock-bigger), [hide a tile](#hide-a-tile), [move a tile](#move-a-tile), [add 5 shortcuts to a "Work" category](#add-several-shortcuts-in-one-category), [change the Tab order](#2-the-settings-api).

## 1. Edit files

### Where the files are

| Folder | Default | Env override | Holds |
|---|---|---|---|
| Data folder | `~/Library/Application Support/portyx/` | `PORTYX_CONFIG_DIR` | `config.json` (shortcuts, pinned services, settings), `todos.json`, `history.json`, `ai-token`. A file that portyx could not read is kept here as `config.json.corrupt-<time>`. A live edit that portyx refused is kept as `config.json.rejected-<time>`. |
| Rice folder | `~/.config/portyx/` | `PORTYX_RICE_DIR` | `theme.css` (see [Theming](#3-theming)) |

- `config.json` does not exist until portyx first saves something (the welcome card or any change in Settings saves it). Until then portyx uses its defaults. To get a starting file, run this once. Run it only if the file does not exist, because it replaces the file:
  `mkdir -p ~/Library/Application\ Support/portyx && curl -s http://127.0.0.1:5050/api/config > ~/Library/Application\ Support/portyx/config.json`
- portyx never creates the rice folder by itself. Run `mkdir -p ~/.config/portyx` to make it, or click Settings > Background > Open folder, which makes it.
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
- Exports and backups hold shortcuts, services and settings. They do not hold to-dos. To-dos sync to Apple Reminders.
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
| `.tile-todo`, `.tile-services`, `.tile-pinned`, `.tile-clock`, `.tile-weather`, `.tile-now-playing`, `.tile-shortcuts` | One class for each tile. |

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

### Hide a tile

Hiding a tile is `theme.css` only. Each tile has a class: `.tile-pinned` (Quick Launch), `.tile-clock`, `.tile-weather`, `.tile-now-playing`, `.tile-todo`, `.tile-services` (Localhost) and `.tile-shortcuts`.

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

A hidden tile skips the Tab key, because a tile with `display: none` cannot take focus. It is hidden, not removed: it still loads its data, so the weather request still runs. Hiding the clock tile is not covered here.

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
/* Swap the left and right columns. Wide windows only. */
@media (min-width: 68.8rem) {
  .tile-shortcuts { order: 1; }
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

`order` only reorders tiles that share a wrapper. To move a tile across columns, turn the three wrappers into `display: contents`. The tiles then sit straight in the page grid, and you place each one with `grid-column` and `grid-row`. This example puts Weather in the left rail, under Localhost, and gives Now Playing the whole row under the clock:

```css
@media (min-width: 68.8rem) {
  .bento-left, .bento-centre, .bento-centre-top { display: contents; }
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

**To undo,** delete the whole block. The built-in layout returns at once. This is tested at 1440 by 900. List every tile in the block. A tile you leave out takes a free cell. Columns are 1, 2 and 3 from the left, and the middle column is the wide one.

A second target, tested the same way: Weather in the right column, under Shortcuts, with Localhost taking the full left column below To do.

```css
@media (min-width: 68.8rem) {
  .bento-left, .bento-centre, .bento-centre-top { display: contents; }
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

The block above leaves tablet (801 to 1100 px) and phone (800 px and below) alone, because it sits in a `min-width: 68.8rem` query. Those widths use their own `order` lists in `apps/web/src/index.css`. A theme can override them with the same selectors. These two overrides are tested at 1000 px and 600 px wide. They put Weather and Now Playing at the top:

```css
@media (50.0625rem <= width <= 68.75rem) {
  .tile-weather, .tile-now-playing { order: 0; }
}
@media (max-width: 50rem) {
  .bento-centre-top { order: 0; }   /* the Weather and Now Playing pair */
}
```

On a phone the Weather and Now Playing pair is one block (`.bento-centre-top`). It moves as one. To move a tile to a place a theme cannot reach, for example into a new wrapper, make a **source edit** in a clone ([Widgets](#4-widgets)). Move its `TileBoundary` block in `apps/web/src/components/dashboard.tsx`, then adjust the `.bento-*` rules in `apps/web/src/index.css`.

The Tab order is a separate setting (`tabPriority`, see [The settings API](#2-the-settings-api)). Moving a tile does not change it.

### What the page security policy blocks

The dashboard allows styles, fonts and images only from its own address. So in `theme.css`:
- Do not use `@import url(https://...)`.
- Do not use a remote font file (`@font-face` with an `https://` source) or a remote image in `url(...)`.
- Use fonts that are already on your Mac, for example `--font-sans: "Avenir Next", system-ui, sans-serif;`.
- A `data:` image works for pictures. A `data:` font does not.

The file must be a regular file of at most 256 KB. A larger file, a folder or an unreadable file gives no theme, and Settings shows the error.

## 4. Widgets

A widget is a tile with its own data. Examples are the weather tile and the Now Playing tile. A widget needs code in 3 places: the daemon, the shared types and the dashboard.

**A Homebrew install has no source tree.** It holds one program with the dashboard built in. To add a widget, work in a clone:

```bash
brew install oven-sh/bun/bun media-control
git clone https://github.com/LukeHawkins/portyx.git
cd portyx
bun install
bun run dev        # live reload: open http://localhost:37293
```

To run your build as the new tab, stop the Homebrew service (`brew services stop portyx`) and run `bash ops/install.sh`. Both use port 5050. See [Build from source](install-from-source.md). Your config and theme files stay the same.

### The touch points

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
6. **A setting for your widget (only if it needs one).** Add the field to `Settings` and `SettingsPatch` in `packages/shared/src/config.ts`. Add its default and merge in `apps/daemon/src/services/config-store.ts` (`defaultConfig`, `withDefaults`, `mergeSettings`). Add its check to `validateSettingsPatch` in `apps/daemon/src/routes/config-validation.ts`. Add its name to `SETTINGS_KEYS` in `apps/daemon/src/routes/config-import-validation.ts`, so export and import keep it. Add a Settings section in `apps/web/src/components/`.
7. **Keyboard.** To give the tile a Tab stop, add its name to `TAB_TARGETS` in `packages/shared/src/keyboard.ts`. Add its label in `apps/web/src/components/settings-keyboard-section.tsx`. Call `useTabIndex(target)` in the tile. Never write a fixed `tabIndex`.
8. **Outside API.** Prefer one with no key. Use HTTPS. Poll no faster than the API allows. A key goes in `.env.local`, never in a `VITE_` name, and you add it to `.env.example` with no value. List the new host in [Privacy](privacy.md), section "What leaves your Mac".

Check your work with `bun run typecheck` and `bun run test`. [`AGENTS.md`](../AGENTS.md) has the rules an AI agent must follow.

The planned command `bun run widget:new <name>` (PLAN.md, Phase 18) will create these files for you. It is planned and does not exist yet.
