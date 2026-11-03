# AGENTS.md

Entry point for AI coding agents (Codex, Cursor, Copilot, Gemini and others). It adds no new rules: [`CLAUDE.md`](CLAUDE.md) holds them, and they apply to every agent. Then read [`.claude/COMMANDS.md`](.claude/COMMANDS.md), [`.claude/CONVENTIONS.md`](.claude/CONVENTIONS.md), [`.claude/AI_WORKFLOW.md`](.claude/AI_WORKFLOW.md), [`.claude/TESTING.md`](.claude/TESTING.md), [`ARCHITECTURE.md`](ARCHITECTURE.md), and [`DESIGN.md`](DESIGN.md) for UI work.

## 4 rules you must not miss

1. **Verify before you say "done".** Run `bun run typecheck` and `bun run test` (not raw `bun test`). Both must pass. Lint only the files you changed: `./node_modules/.bin/biome check --write <files>`. Commit rules are in `CLAUDE.md`.
2. **The daemon is the trust boundary.** Only `apps/daemon` touches the OS or calls outside hosts. It binds to localhost and treats every input as untrusted. The browser code never calls an outside API: it talks only to the daemon (and the AI endpoint).
3. **Never hard-code a `tabIndex`.** Tab order comes from `settings.tabPriority`, through `useTabIndex` (`apps/web/src/lib/use-tab-index.ts`).
4. **Never commit secrets.** Keys go in `.env.local` (git ignores it). Add new variables to `.env.example` with no value.

## Install for a user

Run the README "Install" block. `ops/install.sh` is unattended (no prompts). Success: `curl -s -o /dev/null -w '%{http_code}' http://localhost:5050/` prints `200`. The clone URL is `https://github.com/LukeHawkins/portyx.git`. Only the user can do the Safari homepage settings and the Reminders permission prompt: tell them the steps. Update an existing install with `git pull && bun install && bash ops/install.sh`.

## Add a tile (copy the weather tile; every touch point; `portyx widget new` is planned and does not exist yet)

The same list, for a person without code skills, is in [`docs/customise.md`](docs/customise.md), section "Widgets".

1. Shared type: `packages/shared/src/weather.ts`, exported from `packages/shared/src/index.ts`. Add its SSE event to the union in `packages/shared/src/events.ts`.
2. Daemon service: `apps/daemon/src/services/weather-service.ts`, exported from `services/index.ts`. It polls on an interval, caches the last reply and pushes it over SSE. Tests inject a fake fetch (the `fetchFn` option), so no test calls the network. For a new API, add a fetch timeout and validate the reply shape before you cache it.
3. Daemon route: `apps/daemon/src/routes/weather.ts`, exported from `routes/index.ts`, mounted in `apps/daemon/src/app.ts`. Also: create the service in `app.ts` (like `export const weather`), start it in `apps/daemon/src/index.ts` (`weather.start()`), and send its first snapshot to each new browser in `apps/daemon/src/routes/events.ts`.
4. Tile: `apps/web/src/components/tiles/weather-tile.tsx` + a co-located test. Map the event to its query key in `apps/web/src/hooks/use-daemon-events.ts`. Wire the tile in `apps/web/src/components/dashboard.tsx`: add its query to `QUERIES`, its flag to the `useQueries` and `useReveal` lists, a `DELAY_STYLES` slot and a `TileBoundary` in the grid. Add its `tile-*` class to the `order` lists in `apps/web/src/index.css`. That shows it for every user.
5. Outside API: prefer one with no key. A daemon key never uses a `VITE_` name: add it to the daemon plist template in `ops/launchd/` and to `ops/install.sh` (copy how `PORTYX_BACKUP_DIR` is passed). Use HTTPS, poll no faster than the API's rate limit (weather polls every 15 min by default), and ask the user before you add a new host. When the API fails, keep the last good value and show an error state in the tile, never a blank page. If the user gives no details (for example the coin or currency), ask, or pick a plain default and say which. List it in the README section "What leaves your Mac". No code enforces that list: it is a review rule.

## User settings (no code change)

[`docs/customise.md`](docs/customise.md) has the 3 ways to change settings without a code change: edit `config.json` (applies live), send `PATCH /api/config` (`curl` examples for `tabPriority`, `background` and `backupDir`), and write `theme.css`. Keys sit at the top level, and only the keys you send change. Unlisted Tab areas follow in page order. Ask the user for the order and the background they want. Image names come from `GET /api/wallpapers`. A bad value returns 400 with `{ error, code }` and changes nothing.

**See a change.** Dev (reloads on save): `bun run dev`, then open `http://localhost:37293`. It runs a second daemon on `:37291` with the live data folder and Reminders: set `PORTYX_CONFIG_DIR` and `PORTYX_DISABLE_REMINDERS=1` to keep it apart. Two daemons on one data folder raise `config_edit_ignored` warnings, so a dev daemon needs its own `PORTYX_CONFIG_DIR`. Live new tab: `bash ops/install.sh` builds the binary, installs it to `~/.local/bin/portyx` and reloads the daemon on `:5050`.

## Chores that are easy to miss

- **Bump `simple-icons`:** run `bun apps/daemon/src/services/gen-si-loaders.ts` to regenerate `si-icon-loaders.gen.ts`. A test fails when the file and the package disagree.
- **Add or change a user-visible outside request:** list it in the README section "What leaves your Mac" and in `SECURITY.md`. The IP lookup (`ipwho.is`) is opt-in: never turn it on by default (`LOCATION_AUTO_DEFAULT` in `geo-detect.ts` is `false`). Round stored coordinates to 2 decimals.
- **Text fields have a cap:** names, categories, groups, labels and the display name allow 200 characters (`TEXT_MAX`).
- **Live edits of `config.json`** are validated with the import rules (`validateLiveConfig`), at runtime and at daemon start. An edit is all-or-nothing: an invalid edit keeps the running config, raises the `config_edit_ignored` warning, and the next write moves the file aside as `config.json.rejected-<time>`. A new setting needs its check in `validateSettingsPatch` and its key in `SETTINGS_KEYS`, or a live edit and an import drop it.
- **Restore and import:** both keep this Mac's `backupDir` and `wallpapersDir`. An import keeps the `gateway` too. A restore brings back the `gateway` of the user's own backup and returns `restoreNotes` (`RestoreNote`, `RestoreResponse` in `packages/shared/src/backup.ts`). To-dos are not in exports or backups.
- **Install script check:** `bash ops/install.sh --dry-run` shows what the installer would do and changes nothing. `bash ops/uninstall.sh --dry-run` does the same for removal.

