# AGENTS.md

Entry point for AI coding agents (Codex, Cursor, Copilot, Gemini and others). [`CLAUDE.md`](CLAUDE.md) holds the full code rules, and they apply to every agent. This file adds a guide for the most common job: customising the dashboard for a user. Then read [`.claude/COMMANDS.md`](.claude/COMMANDS.md), [`.claude/CONVENTIONS.md`](.claude/CONVENTIONS.md), [`.claude/AI_WORKFLOW.md`](.claude/AI_WORKFLOW.md), [`.claude/TESTING.md`](.claude/TESTING.md), [`ARCHITECTURE.md`](ARCHITECTURE.md), and [`DESIGN.md`](DESIGN.md) for UI work. A human who wants to contribute should read [`docs/contributing.md`](docs/contributing.md).

## Where a user's customisation lives

A user's customisation lives in the **rice folder**, `~/.config/portyx/` (`PORTYX_RICE_DIR`). It holds `theme.css` and one folder for each user widget, `widgets/<id>/`. portyx writes a guide into that folder, `AGENTS.md`, and the kit types, `widgets/portyx.d.ts`. Run `portyx init` to make the folder and the guides. **If you work for a user, open the rice folder, read its generated `AGENTS.md`, and read [`docs/customise.md`](docs/customise.md).** The text of the generated guide is `apps/daemon/src/services/rice-guides-text.ts`. Keep it and `docs/customise.md` in step.

This repo's source is for core work: a change to portyx itself. A user widget needs no clone, no Bun and no build.

## First: what does the user want?

Most users want a change to the look or the content. They do not want a code change. Choose the lowest layer that works.

| The user wants | Layer | Do this |
|---|---|---|
| A new look: colours, glass, radius, fonts | Theme | Write `~/.config/portyx/theme.css` (run `mkdir -p ~/.config/portyx` first). Read "Theming" in [`docs/customise.md`](docs/customise.md). Start from `examples/themes/`. |
| A bigger or smaller clock | Theme | One rule on `.clock-time`. Exact CSS: [Make the clock bigger](docs/customise.md#make-the-clock-bigger). |
| Hide a tile, or show only some tiles | Setting | Settings > Layout: a look (Calm, Balanced, Full) or a switch per tile, stored as `hiddenTiles`. An AI sends one `PATCH /api/config`: [Looks](docs/customise.md#looks). CSS `display: none` still works: [Hide a tile](docs/customise.md#hide-a-tile). |
| Move a tile | Theme | **Ask the user where it should go first.** A move does not change the Tab order. Swapping tiles or columns is `order`. Moving across columns is a full `grid-column` recipe, with tablet and phone overrides, all in `theme.css`: [Move a tile](docs/customise.md#move-a-tile). Only a new wrapper needs a source edit in a clone. |
| Shortcuts, pinned servers, background, location, intervals | Settings | `PATCH /api/config`, `POST /api/shortcuts`, `POST /api/services` on `http://127.0.0.1:5050`, or edit `config.json`. A 5-link example is in [Add several shortcuts in one category](docs/customise.md#add-several-shortcuts-in-one-category). |
| The Tab order | Settings | `PATCH /api/config` with `tabPriority`. Names and a `curl` example are in [The settings API](docs/customise.md#2-the-settings-api). The Tab order is not the tile order. |
| A new tile (the price of a coin, a timer, a countdown) | Widget | `portyx widget new <id>`, then write `widgets/<id>/tile.tsx` and `widget.json` in the rice folder. No clone. Details: [Widgets](docs/customise.md#4-widgets). |
| Replace a built-in tile, the clock face included | Widget | Set `"replaces"` in `widget.json`. [Replace a built-in tile](docs/customise.md#replace-a-built-in-tile). |
| Resize or move a widget | Theme | Rules on `.tile-widget-<id>` in `theme.css`. [Place and size a widget](docs/customise.md#place-and-size-a-widget). |
| A new built-in tile, or new behaviour in portyx | Code | Work in a clone of the repo. See "Add a built-in tile" below. |

A Homebrew install has no source tree. If `which portyx` points into a Homebrew folder and there is no clone, use the Theme, Widget and Settings layers. For a core code change, ask the user to clone the repo: [`docs/install-from-source.md`](docs/install-from-source.md).

Prompts users give you are in [`docs/with-ai.md`](docs/with-ai.md). Typical ones: "make it look like an old terminal", "make the clock bigger", "add my 5 work links", "pin port 3000 as My API", "use the images in this folder as my background", "make me a tile that shows the Bitcoin price".

**Ask before you guess.** If the user wants links but gives no addresses, ask for them. Do not invent URLs. If the request is vague ("a calm theme"), pick one plain reading, say which, and offer to change it.

### Safe working rules for theme and settings changes

1. **Back up first.** Copy an existing `theme.css` to a timestamped name before you replace it. `GET /api/config` before you change settings, so you can set the old values back.
2. **Touch only 4 places:** `~/.config/portyx/theme.css`, the widget folders `~/.config/portyx/widgets/<id>/`, the settings API, and `config.json` in the data folder. Edit no other file on the user's Mac.
3. **Say what you will change, in one line, before you change it.** Verify after: read the config back with `curl -s http://127.0.0.1:5050/api/config`, or open `http://localhost:5050` and look. Do not report "done" before you do. If the user must give facts (the 5 link addresses, a tile position), ask. Do not invent them.
4. **Send `Content-Type: application/json`** on every write. Send only the keys that change. A bad value returns `400` with `{ error, code }` and changes nothing.
5. **Never put a token in a command or a file.** The AI token goes in Settings > Advanced > AI backend only.
6. **A theme is CSS only.** Max 256 KB. No `@import url(https://...)`, no remote fonts, no remote images in `url(...)`: the page security policy blocks them. Use fonts already on the Mac. A `data:` image works, a `data:` font does not.
7. **Light and dark both work.** Put dark values in `:root`. Put light values under `:root.light`, never in a plain `:root`. Keep `--foreground` on `--glass-fill` at a contrast of 4.5:1 or better. Do not override `--color-*`.
8. **An accent colour set in Settings beats `theme.css`.** If the accent does not change, tell the user to pick "Default" for the accent, or set `accentColor` to `null`.
9. **Check theme errors.** Settings > Background shows "Custom theme: active" or the error. `GET /api/health` lists `warnings`.
10. **Tell the user how to undo.** Theme: delete `theme.css`. Settings: restore the old value, or use Settings > Backup.
11. **A widget is code that runs in its own sandbox.** Write only `tile.tsx` and `widget.json` in its folder. Import only `react`, `react/jsx-runtime` and `portyx`, and only the React names in `WIDGET_REACT_NAMES` (`packages/shared/src/widgets.ts`). List each outside host in `hosts`, and ask the user for the web address: never invent one. Read data with `useFetchJson`, never with `fetch`. Use no remote image (inline SVG or `data:` URLs only) and no `localStorage`: the sandbox blocks both. Put no key, token or secret in a widget, because it travels in exports and backups. Style with the `style` prop and the theme tokens only (`WIDGET_TOKENS`). Run `portyx check` and make it exit with 0. Look at the dashboard. Tell the user how to undo: delete the widget folder, or switch it off in Settings > Widgets.
12. **To test a theme or a widget without touching the real tab,** run a second daemon with its own folders. Use a port that is not 5050: `PORTYX_CONFIG_DIR=/tmp/p/cfg PORTYX_CACHE_DIR=/tmp/p/cache PORTYX_BACKUP_DIR=/tmp/p/bak PORTYX_RICE_DIR=/tmp/p/rice PORTYX_DISABLE_REMINDERS=1 portyx serve --port 5094`.

## 4 rules you must not miss (code changes)

1. **Verify before you say "done".** Run `bun run typecheck` and `bun run test` (not raw `bun test`). Both must pass. Lint only the files you changed: `./node_modules/.bin/biome check --write <files>`. Commit rules are in `CLAUDE.md`.
2. **The daemon is the trust boundary.** Only `apps/daemon` touches the OS or calls outside hosts. It binds to localhost and treats every input as untrusted. The browser code never calls an outside API: it talks only to the daemon (and the AI endpoint).
3. **Never hard-code a `tabIndex`.** Tab order comes from `settings.tabPriority`, through `useTabIndex` (`apps/web/src/lib/use-tab-index.ts`).
4. **Never commit secrets.** Keys go in `.env.local` (git ignores it). Add new variables to `.env.example` with no value.

## Install for a user

Default: Homebrew, on an Apple silicon Mac with macOS 13 or later. Run `brew install lukehawkins/tap/portyx`, then `brew services start portyx`. Check with `portyx doctor`, which changes nothing. Success: `curl -s -o /dev/null -w '%{http_code}' http://localhost:5050/` prints `200`. Details: [`docs/install.md`](docs/install.md).

From source (only for code work): [`docs/install-from-source.md`](docs/install-from-source.md). `ops/install.sh` is unattended (no prompts). The clone URL is `https://github.com/LukeHawkins/portyx.git`. Update a source install with `git pull && bun install && bash ops/install.sh`. The Homebrew service and the source install both use port 5050: run only one.

Only the user can do the Safari homepage settings and the Reminders permission prompt: tell them the steps.

## Add a built-in tile (core work: copy the weather tile; every touch point)

Use this only to change portyx itself. A tile for one user is a widget in the rice folder, with no clone. The same list is at the end of [`docs/customise.md`](docs/customise.md), section "Widgets". Work in a clone, never in the installed binary.

1. Shared type: `packages/shared/src/weather.ts`, exported from `packages/shared/src/index.ts`. Add its SSE event to the union in `packages/shared/src/events.ts`.
2. Daemon service: `apps/daemon/src/services/weather-service.ts`, exported from `services/index.ts`. It polls on an interval, caches the last reply and pushes it over SSE. Tests inject a fake fetch (the `fetchFn` option), so no test calls the network. For a new API, add a fetch timeout and validate the reply shape before you cache it.
3. Daemon route: `apps/daemon/src/routes/weather.ts`, exported from `routes/index.ts`, mounted in `apps/daemon/src/app.ts`. Also: create the service in `app.ts` (like `export const weather`), start it in `apps/daemon/src/index.ts` (`weather.start()`), and send its first snapshot to each new browser in `apps/daemon/src/routes/events.ts`.
4. Tile: `apps/web/src/components/tiles/weather-tile.tsx` + a co-located test. Map the event to its query key in `apps/web/src/hooks/use-daemon-events.ts`. Wire the tile in `apps/web/src/components/dashboard.tsx`: add its query to `QUERIES`, its flag to the `useQueries` and `useReveal` lists, a `DELAY_STYLES` slot and a `TileBoundary` in the grid. Add its `tile-*` class to the `order` lists in `apps/web/src/index.css`. That shows it for every user.
5. Outside API: prefer one with no key. A daemon key never uses a `VITE_` name: add it to the daemon plist template in `ops/launchd/` and to `ops/install.sh` (copy how `PORTYX_BACKUP_DIR` is passed). Use HTTPS, poll no faster than the API's rate limit (weather polls every 15 min by default), and ask the user before you add a new host. When the API fails, keep the last good value and show an error state in the tile, never a blank page. If the user gives no details (for example the coin or currency), ask, or pick a plain default and say which. List it in [`docs/privacy.md`](docs/privacy.md), section "What leaves your Mac". No code enforces that list: it is a review rule.

## User settings (no code change, detail)

[`docs/customise.md`](docs/customise.md) has the 3 ways to change settings without a code change: edit `config.json` (applies live), send `PATCH /api/config` (`curl` examples for `tabPriority`, `background` and `backupDir`), and write `theme.css`. Keys sit at the top level, and only the keys you send change. Unlisted Tab areas follow in page order. Ask the user for the order and the background they want. Image names come from `GET /api/wallpapers`. A bad value returns 400 with `{ error, code }` and changes nothing.

**See a change.** Dev (reloads on save): `bun run dev`, then open `http://localhost:37293`. It runs a second daemon on `:37291` with the live data folder and Reminders: set `PORTYX_CONFIG_DIR` and `PORTYX_DISABLE_REMINDERS=1` to keep it apart. Two daemons on one data folder raise `config_edit_ignored` warnings, so a dev daemon needs its own `PORTYX_CONFIG_DIR`. Live new tab: `bash ops/install.sh` builds the binary, installs it to `~/.local/bin/portyx` and reloads the daemon on `:5050`.

## Chores that are easy to miss

- **Bump `simple-icons`:** run `bun apps/daemon/src/services/gen-si-loaders.ts` to regenerate `si-icon-loaders.gen.ts`. A test fails when the file and the package disagree.
- **Add or change a user-visible outside request:** list it in [`docs/privacy.md`](docs/privacy.md), section "What leaves your Mac", and in `SECURITY.md`. The IP lookup (`ipwho.is`) is opt-in: never turn it on by default (`LOCATION_AUTO_DEFAULT` in `geo-detect.ts` is `false`). Round stored coordinates to 2 decimals.
- **Text fields have a cap:** names, categories, groups, labels and the display name allow 200 characters (`TEXT_MAX`).
- **Live edits of `config.json`** are validated with the import rules (`validateLiveConfig`), at runtime and at daemon start. An edit is all-or-nothing: an invalid edit keeps the running config, raises the `config_edit_ignored` warning, and the next write moves the file aside as `config.json.rejected-<time>`. A new setting needs its check in `validateSettingsPatch` and its key in `SETTINGS_KEYS`, or a live edit and an import drop it.
- **Rice bundle in export, import and backup:** a `ConfigExport` carries `rice: { files }` with `theme.css` and `widgets/<id>/{tile.tsx, widget.json}` (never the generated guides). Widgets that arrive by import or restore are added to `disabledWidgets` (`widgets_off`), and an arriving `theme.css` is held as `theme.incoming.css` until the user accepts it (`theme_incoming`). A replaced local file is copied to `<rice>/.replaced/<time>/` first (`rice_files_replaced`). See [`CONFIG-BACKUP.md`](CONFIG-BACKUP.md) and [`SECURITY.md`](SECURITY.md).
- **Widget sandbox:** every widget runs in an iframe with `sandbox="allow-scripts"` (`WIDGET_FRAME_SANDBOX`), served at `/widgets/<id>/frame` (`services/widget-frame.ts`) with a strict CSP: no network, no remote images, only the cached `/widgets/runtime.js` and the inline widget by hash. The page and the frame talk only through the bridge (`apps/web/src/widgets/host-bridge.ts` on the page, `frame-bridge.ts` in the frame). A widget never gets the page, storage, cookies, settings or the local API. Never add `allow-same-origin` or another sandbox flag, never widen the frame CSP, and keep every bridge message checked. A new React name for widgets goes in `WIDGET_REACT_NAMES` and the runtime together. Model and limits: [`SECURITY.md`](SECURITY.md).
- **Widget kit:** a new kit export needs the same change in `apps/web/src/widgets/kit.tsx`, `packages/shared/src/widget-kit-dts.ts` and the kit list in `apps/daemon/src/services/widget-compiler.ts`, and its line in `rice-guides-text.ts` and `docs/customise.md`.
- **Restore and import:** both keep this Mac's `backupDir` and `wallpapersDir`. An import keeps the `gateway` too. A restore brings back the `gateway` of the user's own backup only when it is empty or on this Mac (`127.x`, `localhost`, `[::1]`). Otherwise it keeps this Mac's gateway and `restoreNotes` holds `gateway_not_restored`. A restore returns `restoreNotes` (`RestoreNote`, `RestoreResponse` in `packages/shared/src/backup.ts`). To-dos are not in exports or backups.
- **Install script check:** `bash ops/install.sh --dry-run` shows what the installer would do and changes nothing. `bash ops/uninstall.sh --dry-run` does the same for removal.

