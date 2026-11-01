# ARCHITECTURE.md — Portyx

> Keep this matched to reality — update it in the same commit that changes the architecture (see the CLAUDE.md update rule).

## System Overview

```
                    Safari "new tab" → http://localhost:5050
┌──────────────────────────────────────────────────────────┐
│                  apps/web — React SPA (Vite)               │
│   Bento dashboard: services · clock · search · weather ·   │
│   now-playing · shortcuts · controls · AI ask-bar          │
└───────────────┬────────────────────────────┬──────────────┘
                │ REST + SSE (localhost)      │ OpenAI-compatible
                │                             │ /v1/chat/completions
┌───────────────▼──────────────┐   ┌──────────▼───────────────┐
│  apps/daemon — Hono (Bun)     │   │  Caddy (TLS, :443)        │
│  always-on launchd agent      │   │       │ reverse proxy     │
│  ── the only native surface ──│   │  ┌────▼──────────────┐    │
│  /api/services   (lsof + TCP) │   │  │ claude-code-proxy │    │
│  /api/nowplaying (mediaremote)│   │  │ (Rust, localhost) │    │
│  /api/launch     (open -a)    │   │  │ bearer auth +     │    │
│  /api/weather    (Open-Meteo) │   │  │ model mapping →   │    │
│  /api/shortcuts  (favicon)    │   │  │ `claude --print`  │    │
│  /api/apps       (readdir)    │   │  │ model mapping →   │    │
│  /api/config     (JSON store) │   │  └───────────────────┘    │
│  /api/wallpapers (sips cache) │   │                           │
│  /api/events     (SSE push)   │   │                           │
│  serves built SPA in prod     │   └───────────────────────────┘
└───────────────┬──────────────┘
                │ shell-outs / fs
        ┌───────▼─────────────────────────────┐
        │ macOS: lsof · open · media-control   │
        │ ~/Library/Application Support/        │
        │   portyx/config.json          │
        └──────────────────────────────────────┘
```

## Module Map

| Module / dir | Responsibility |
|---|---|
| `apps/web` | The dashboard SPA. Renders bento widgets, holds UI state (Zustand), reads daemon state via TanStack Query + an SSE subscription. The `useDaemonEvents` hook (mounted once at the app root) opens the `/api/events` EventSource and folds pushed payloads into the Query cache under matching keys (each per-event `JSON.parse` is guarded, so one malformed frame can't drop the channel). The connection is **visibility-gated**: the hook drops the stream when `document.hidden` and reconnects on show, so a backgrounded new-tab page lets the daemon's idle gating fire (and it sets a `data-tab-hidden` root attribute that pauses the wallpaper drift while hidden). On `config` events it also calls `useUiStore.setTheme` so the theme stays converged across tabs, and it tracks SSE up/down in `useUiStore.connected` (an offline indicator) via `onopen`/`onerror` (theme is dual-written: localStorage for instant no-flash load, daemon config for cross-tab SSE propagation — see DECISIONS.md). **No native access** — everything device-specific is a daemon call. The `ControlsStrip` holds the theme toggle and opens `SettingsDialog`; the dialog is conditionally rendered so it remounts fresh on each open. Two utility modals (Phase 11/13) call the daemon AI proxy (`/api/ai/v1`) as an OpenAI client (`lib/llm.ts`), streaming the reply into local component state: `AssistantModal` (a chat; conversation not persisted) and `MeetingNotesModal` (a one-shot transcript→notes tool with a hidden system prompt and copy-to-clipboard; ephemeral by design). Both open from `utility`-kind shortcuts via `useUiStore.openModalById` and are conditionally rendered in `App.tsx` so each remounts fresh. Each tool in the `lib/utilities.ts` registry carries `requires?: "ai"`; `useAiAvailable()` (`lib/use-ai-available.ts`, the one place that decides, from `GET /api/ai/status`) gates them: without AI the shortcut form has no Tool kind, `utility` shortcuts for those tools are hidden (grid, Pinned, search) but stay in the config, and `openModalById` ignores them. |
| `apps/daemon` | Always-on Hono server. Owns all native I/O, the JSON config store, the Open-Meteo proxy, the wallpaper cache, and (in prod) serving the built SPA. Routes grouped by resource under `src/routes/` (each validates its own input at the edge), logic in `src/services/` (`ConfigStore`, `EventBus`, `WallpaperStore`, `ServiceMonitor`). The app is assembled by a `createApp(store, bus, options)` factory so tests inject throwaway dependencies. Mutations publish on the `EventBus`, which fans out to every open `/api/events` SSE stream. `ServiceMonitor` is the localhost status engine: on a cheap interval it discovers listening ports (`lsof`, parsed in `port-probe.ts`), TCP-probes each (IPv4+IPv6 loopback) for real up/down, fetches per-port HTTP title/favicon once, merges with the user's pins, and publishes a `services` event only when the snapshot changes. Constructed inert (no timers); the server entry gates `monitor.start()/stop()` on SSE subscriber activity (see Data Flow → Idle gating), tests drive `refresh()` directly with fake probes. `WallpaperStore` reads the effective folder on every call (`settings.wallpapersDir`, else the install-time env `WALLPAPERS_DIR`, else none), so a folder change needs no restart, and serves downscaled JPEGs (via macOS `sips`) cached under `~/Library/Caches/portyx`, content-addressed by source identity. Shortcuts mirror the services shape: `ShortcutIcons` fetches a URL shortcut's page title + favicon once and caches both to disk (favicon bytes served same-origin, index in `index.json`); `ShortcutMonitor` resolves the stored shortcuts into a `ShortcutView[]` (name/icon = override → fetched → derived) and publishes it over SSE — `refresh()` is the instant path (config + cached metadata), `warm()` the background fetch (no polling loop, since shortcuts change only on edit); `shortcut-launch.ts` validates a target and shells out to `open` / `open -a`. `NowPlayingMonitor` is the media engine, and unlike the others it's **push, not poll**: it subscribes to `media-control stream` (a long-lived process that emits only on a real change — track, play state, or position) and publishes a `nowplaying` event when a *significant* field differs from the last (title/artist/album/playing/duration/**position anchor**/artwork). The position carries its measurement time (`elapsedAt`, from `media-control`'s `timestamp`) so the client interpolates the bar correctly between events — fixing a timeline that the old poll model got almost always wrong by reading the stale `elapsedTime` as "now". Stream parsing/merging is pure (`applyStreamLine` + `extractRaw` in `nowplaying.ts`, the only thing touching the binary; `media-control` rather than `nowplaying-cli` because the latter's MediaRemote access broke on macOS 15.4+) and the stream self-heals (respawned if it exits). The stream runs on a pty (libutil `openpty` via `bun:ffi`) so `media-control` line-buffers — piped plainly it block-buffers and changes arrive minutes late (see DECISIONS.md). A two-event play/pause burst is coalesced into one push; a one-shot `read()` seeds `state` at `start()` for a fresh GET / on-connect snapshot. Artwork is fetched once per track and held in memory for `/api/nowplaying/artwork`, cache-busted by a content hash. Transport commands are a validated `POST /api/nowplaying/control` passed through to `media-control` **fire-and-forget** — the stream reports the new state, so no blocking re-poll locks the UI. `TodoSync` + `TodoStore` back the to-do list: a flat-JSON `todos.json` is the UI's source of truth (instant optimistic add/toggle/delete, pushed over SSE), and a single serialized queue writes each change through to the macOS **Reminders** app via injection-safe `osascript`/JXA (`reminders.ts` — user data travels as `argv`, never interpolated) and gently polls it back to reconcile external (iPhone) changes; cache-first because the scripting bridge is cold-slow. See DECISIONS.md. |
| `packages/shared` | TypeScript types that form the web↔daemon API contract (service status, shortcut, weather, now-playing, to-do, config). Imported by both sides via path alias. |
| *(external)* `claude-code-proxy` + Caddy | Standalone always-on LLM gateway (Rust). Its source isn't in this repo — `ops/build-gateway.sh` builds the pinned upstream into `ops/bin/` and a launchd agent runs it on `:8787`; consumed as an OpenAI endpoint. |

## Data Flow

- **Live device state (services, now-playing)** flows daemon → web. The daemon watches the OS and **pushes** changes to the SPA over **SSE**; TanStack Query holds the cache. The browser never polls the OS (it can't). The interval-based engines (`ServiceMonitor`, `WeatherService`, `TodoSync`) share one self-scheduling `PollLoop` helper (`services/poll-loop.ts`: immediate first tick, non-overlapping cycles, interval re-read each cycle, swallowed tick errors, clean stop); `NowPlayingMonitor` is event-driven instead (`media-control stream`), so it has no poll loop.
- **Idle gating (near-zero idle CPU).** The live engines — the service scan (every few seconds), the Now Playing `media-control stream`, and the gentler 60s to-do/Reminders poll — are **gated on whether any tab is *visibly* open**. `EventBus.onActivity(onActive, onIdle)` fires when the SSE subscriber count crosses zero (0→1 / 1→0); the server entry (`index.ts`) wires it to `start()`/`stop()` those engines, so with no dashboard open the daemon runs no scan, no `media-control` stream, and no `osascript` polling, and the first connecting tab resumes them (with an immediate refresh / seed). The "visibly" matters: `useDaemonEvents` closes its SSE stream when the tab is hidden (`document.hidden`), so a backgrounded new-tab page counts as zero subscribers and the daemon goes idle even while the tab still exists — without this, a hidden tab would pin the loops on. Weather stays always-on (its 15-min interval costs almost nothing, and gating it would refetch on every tab open).
- **Shortcuts** flow web → daemon (CRUD on the config store) → resolved by `ShortcutMonitor` and pushed back over **SSE** as a `ShortcutView[]` (display name + same-origin favicon URL). The daemon fetches each URL's title/favicon (the browser can't, cross-origin) and caches them; launching a shortcut is a `POST /api/shortcuts/:id/launch` that shells out to `open`.
- **User config (pin a service, add a shortcut, change settings)** flows web → daemon via REST mutations → written to the JSON store → re-broadcast over SSE so every open tab stays in sync.
- **Weather** flows Open-Meteo → daemon (proxy + light cache) → web, keyed by the configured location.
- **To-dos** are cache-first and two-way. A mutation lands in the daemon's `todos.json` and pushes a fresh `todos` snapshot over SSE *instantly*; `TodoSync` then writes it through to the macOS Reminders app on a single serialized `osascript` queue (so it reaches iPhone via iCloud) and gently polls Reminders back to reconcile changes made on other devices. The slow, fallible bridge never blocks a request — a failed write-through flags the item and retries on the next poll. Only *incomplete* reminders are synced, so completing an item (here or on iPhone) marks it done in Reminders and drops it from the list; Reminders wins for a linked item's title, and an in-flight local change is shielded. The poll is idle-gated like the other loops.
- **AI** flows browser → daemon proxy → `claude-code-proxy` → `claude --print`, streamed back via SSE. The browser calls `POST /api/ai/v1/chat/completions` on the daemon (same origin, no token). The daemon forwards it to `${settings.gateway.baseUrl}/v1/chat/completions` (when `baseUrl` is empty it uses `http://127.0.0.1:8787`) and adds `Authorization: Bearer <token>` itself. It removes any incoming `Authorization`, `Cookie` and hop-by-hop headers, limits the body to 1 MB, allows only `http:`/`https:` upstream URLs and only the `chat/completions` path, and streams the upstream body back unbuffered with the upstream status. It aborts the upstream request when the client disconnects. No token gives 503 `ai_unavailable`; an upstream failure gives 502 `ai_upstream`. **Where the token lives:** `<config dir>/ai-token` (mode 0600, atomic write, handled by `AiTokenStore`), or env `PORTYX_AI_TOKEN` as the fallback. It is never in `config.json`, an export, a backup, a log or a response. `GET /api/ai/status` returns `{ available, tokenSet, baseUrl }`; `PUT /api/ai/token` with `{ token }` (1 to 4096 characters) or `{ token: null }` (delete) returns 204. All three routes sit under `/api`, so the global request guard applies. The shared contract is `packages/shared/src/ai.ts`. The web client is `apps/web/src/lib/llm.ts`.

## Core Data Model

User state spans three JSON documents the daemon persists — `config.json`, `todos.json` and `history.json` (kept apart because to-dos churn and grow far more than config, and the other monitors re-read config):

- `services[]` — pinned localhost services: `{ id, name?, port, autoDiscovered, icon? }` (name overrides the auto-detected title).
- `shortcuts[]` — `{ id, kind: "url" | "app" | "utility", target, name?, iconUrl?, icon?, category, pinned }` (name/icon overrides auto-fetched favicon/title).
- `settings` — `{ theme, showShortcutLabels, showClockSweep, accentColor: { accent, fg } | null, backupDir: string | null, background: { mode: "gradient" | "color" | "image", gradient, color }, wallpapersDir, displayName, wallpaper, location: { lat, lon, label }, intervals, gateway: { baseUrl }, overlayOpacity, searchHistory, tabPriority }`. `searchHistory` (boolean, default true, an old config gains it) turns search history on or off. portyx ships no wallpaper images: the default `background` is a gradient preset (`DEFAULT_BACKGROUND`). The user picks a gradient, a `#rrggbb` colour, or `image` mode, which shows `wallpaper` (a filename) from the folder `wallpapersDir` (absolute path, or null). `background` merges field by field on PATCH. An old config with no `background` migrates to mode `image` when its `wallpaper` is set, else to the default. `GET /api/wallpapers` returns `{ dir, wallpapers, error }` (`error`: `not_found`, `not_a_directory`, `unreadable`, never a 500); `GET /api/wallpapers/:name` serves only image files directly inside the folder (no path components, symlinks must resolve inside it). A `wallpapersDir` change is broadcast by the normal `config` SSE event, so open tabs refetch the list. `POST /api/system/choose-folder` runs the native macOS folder dialog through `osascript` and returns `{ path }` (`null` on cancel, 500 on any other failure). The global request guard protects that route and every other write (see Request guard).
- `todos[]` (in `todos.json`) — `{ id, title, completed, createdAt, reminderId?, pending?, error? }`. `reminderId` links to the Apple Reminders item; `pending`/`error` track the sync state of the latest local change.
- `entries[]` (in `history.json`) — portyx's own search history: `{ kind: "shortcut" | "url" | "search", value, visits[], count }`. Written next to `config.json` (same `PORTYX_CONFIG_DIR`), atomically, by `HistoryStore`. It records only what the user opened or typed through portyx. It is never browser history: portyx reads no Safari data. Capped at 500 entries (lowest frecency evicted), 10 visits kept per entry. A corrupt file is renamed to `history.json.corrupt-<timestamp>`, never deleted. Entry values are never logged.

**History routes** (`/api/history`): `GET` returns `{ entries }` (shortcut entries whose shortcut no longer exists are left out); `POST` takes `{ kind, value }`, validates it (`url` must be http or https, `search` is trimmed and whitespace-collapsed, `shortcut` must be an existing id, `value` at most 2048 chars, body at most 16 KB) and returns 204 or 400; `DELETE` clears the history and returns 204. When `settings.searchHistory` is false, `POST` returns 409 `history_disabled` and writes nothing, and `GET` returns `{ entries: [] }`. A settings change from true to false clears the store and deletes `history.json` (a `ConfigStore.onSettingsChange` listener wired in `createApp`; idempotent).

### Keyboard Tab order

`settings.tabPriority` is a list of distinct `TabTarget` names (`packages/shared/src/keyboard.ts`: `search`, `quick-launch`, `shortcuts`, `services`, `todos`, `now-playing`, `weather`, `controls`). The listed areas get the first Tab stops, in list order. Every other control follows in page order. The default is `DEFAULT_TAB_PRIORITY`: search, quick-launch, shortcuts. An empty list is valid (page order only).

- **Rule: never hard-code a `tabIndex`.** A control asks `useTabIndex(target)`, which returns `tabIndexFor(target, settings.tabPriority)`: the 1-based list position, or 0 when the area is not listed.
- **Daemon.** `validateSettingsPatch` accepts `tabPriority` only when `isTabPriority` passes. The store falls back to the default when a stored value is missing or invalid. Export and import keep it (`SETTINGS_KEYS`).
- **User.** Settings > Keyboard (`settings-keyboard-section.tsx`) moves, removes and adds areas, and resets to the default. Each change saves at once through `PATCH /api/config`.
- **The user's AI.** To change the order, edit `settings.tabPriority` in `config.json` (restart the daemon), or send `PATCH /api/config` with `{ "tabPriority": [...] }`. To change the default for new installs, edit `DEFAULT_TAB_PRIORITY`. To add a new area, add it to `TAB_TARGETS`, add its label in the Keyboard section, and call `useTabIndex` in that area.

### Config export, import and backup

`ConfigExport` (`packages/shared/src/backup.ts`) is the one envelope: `{ format: "portyx-config", version, exportedAt, config }`. Export, import and every backup file use it.

| Route | Behaviour |
|---|---|
| `GET /api/config/export` | The current config as a `ConfigExport`, with `Content-Disposition: attachment; filename="portyx-config-YYYY-MM-DD.json"`. |
| `POST /api/config/import` | Body limit 1 MB (413 above). Validates the whole document first (`routes/config-import-validation.ts`, which reuses the shortcut, service and settings validators). Any issue gives 400 `ImportErrorResponse` and nothing is written. Success replaces services, shortcuts and settings through the atomic store write, publishes the `config` event, re-scans services and shortcuts (their SSE events), and returns the new `PortyxConfig`. A wrong `format` or a `version` above `CONFIG_EXPORT_VERSION` is rejected. Missing settings take defaults; unknown fields are dropped. |
| `GET /api/config/backup` | `BackupStatus`: effective folder, newest backup time, file count, last write error, and the restore offer. |
| `POST /api/config/restore` | Restores the backup named in `BackupStatus.restore` through the same validate-then-write path. 409 when the config is not fresh (a config is fresh when it has no shortcuts and no services); 404 when no backup holds data. |

`BackupService` (`services/backup-service.ts`) backs up after every config write. `ConfigStore.onWrite` notifies it, so settings, shortcut and service CRUD, import and restore all trigger it. The write is debounced about 2 s, and one check runs at daemon start. The folder is `settings.backupDir`, else env `PORTYX_BACKUP_DIR`, else backup is off. Each backup is `<dir>/config-<UTC timestamp>.json`, written to a temp file in the same folder and renamed. The write is skipped when the newest backup already holds the same config. Rotation keeps the newest `BACKUP_KEEP` files and deletes only names that match `config-<timestamp>.json` exactly, never the file just written and never any other file in the folder. A write error is held in the status and never crashes the daemon or blocks a config write. The restore offer picks the newest valid backup that holds shortcuts or services.

**Folder paths and import.** `backupDir` and `wallpapersDir` use one rule, `isAbsoluteFolderPath` (`packages/shared/src/paths.ts`): starts with `/`, no NUL, 1 to 1024 characters, no `..` segment. The daemon checks it on PATCH, and the settings `FolderField` uses it as its `validate` rule. Import and restore never take either folder from a file (a junk `wallpapersDir` in a file is ignored, not an error). They keep the file's `wallpaper` filename only if this Mac's effective folder lists it (the `WallpaperStore` listing), else `wallpaper` becomes null. `background` comes from the file. A settings-listener error (for example a failed history clear) is logged and never fails the write, nor skips the `config` event.

### Rice folder, theme file and live reload

Users and AI agents customise portyx by editing files and see the result at once. Two files are watched, each by one `fs.watch` on its folder (`services/dir-watch.ts`). Editors replace files by rename, so the folder is watched, not the file. If the folder does not exist, the nearest existing ancestor is watched, and the watch moves into the folder when it appears. There is no polling. Both watchers release on SIGTERM and SIGINT.

**Rice folder.** Env `PORTYX_RICE_DIR`, default `~/.config/portyx/`. The daemon never creates it. A missing folder or file means "no theme".

**Theme file.** `<rice dir>/theme.css` (`THEME_FILE`), handled by `ThemeService` (`services/theme-service.ts`). The file is untrusted input. It is read only if it is a regular file of at most `THEME_MAX_BYTES`. A larger file, a folder, or an unreadable file gives `exists: false` and an `error` in `ThemeState`, and the CSS is served empty. `version` is a content hash. After a change (debounced about 100 ms) the service publishes a `theme` SSE event, but only when the `ThemeState` differs. Every new SSE client also gets the current `theme` state on connect.
- `GET /api/theme` returns `ThemeState`.
- `GET /api/theme.css` returns the CSS as `text/css; charset=utf-8` with `X-Content-Type-Options: nosniff`, `Cache-Control: no-cache`, and `ETag: "<version>"` (quoted, as HTTP requires). It answers 304 to a matching `If-None-Match`. With no file the body is empty and there is no `ETag`.
- Routes take no path parameter. Only that one file can be served.

**Config live reload.** `ConfigWatcher` (`services/config-watcher.ts`) watches `config.json` in the config folder. A change from outside the daemon (a hand or AI edit) is re-read by `ConfigStore.reloadFromDisk()` through the same `withDefaults` path as a normal read. Then the watcher publishes `config`, and the monitors re-scan (`services` and `shortcuts` events), like after an import.
- The daemon's own writes are ignored: the store keeps a hash of the last content it wrote, read or loaded, and a change with the same hash is skipped. This prevents a reload loop.
- Debounce is about 150 ms.
- Invalid JSON, an invalid shape (not an object, `services` or `shortcuts` not an array, `settings` not an object) or a file over 1 MB: the in-memory config stays, the file is never overwritten, and one log line is written (no file content). The next change is tried again. A deleted file is ignored.
- A valid outside edit reaches the write observers like any write, so `BackupService` backs it up. It also runs the settings listeners (for example, search history off clears the history).
- `history.json` is not watched.

### Request guard

One middleware (`apps/daemon/src/routes/request-guard.ts`) is mounted once in `createApp` for `/api/*`. No route has its own guard. The rules run in this order. A failure returns `{ error, code }`.

1. **Host (all methods).** The `Host` header (compared lower-case; the request URL host is used if the header is missing) must be `localhost`, `127.0.0.1` or `[::1]`, with an optional numeric port. A trailing dot, `0.0.0.0` and `127.0.0.2` are refused. Otherwise 403 `bad_host`. A DNS-rebinding page on `http://evil.tld:<port>` sends a matching `Origin` and `Host`, so a same-origin check passes it. Only the `Host` allow-list stops it, and it also stops that page from reading GET routes.
2. **Origin (POST, PUT, PATCH, DELETE).** An `Origin` header, when present, must equal `http://<Host>` or, outside production only (`NODE_ENV !== "production"`), the dev web origin `http://localhost:37293`. Otherwise 403 `cross_origin`. This refuses `null`, look-alike hosts and a page on another localhost port. A missing `Origin` (curl, scripts) passes. CORS alone does not stop a website from sending a write.
3. **Content type (writes that have a body).** The body must be `application/json`. Otherwise 415 `unsupported_media_type`. `text/plain` is a CORS "simple" type, so a cross-site page can send it with no preflight, and `c.req.json()` parses it. Every mutating route takes JSON or no body, so there is no exception.

Vite's dev proxy (`changeOrigin: true`) sends `Host: 127.0.0.1:37291` and keeps the browser `Origin` (`http://localhost:37293`), so it passes rules 1 and 2. Open the dev page at `localhost:37293`, not `127.0.0.1:37293`.

**Reminders kill switch.** `PORTYX_DISABLE_REMINDERS=1` stops all Apple Reminders access: no poll loop, no write-through, and the `osascript` spawn in `reminders.ts` refuses. To-dos then live only in `todos.json`. A to-do with no `reminderId` stays `pending`, so use a separate `PORTYX_CONFIG_DIR` for such a daemon.

Live runtime state (current service up/down, current track) is derived on the daemon and never persisted.

## Key Invariants

- **The daemon is the only component with native/OS access, and it binds to localhost only.** The browser has zero native capability by design.
- **`packages/shared` is the single source of truth for the API contract.** Both sides import the same types; a shape change is one edit.
- **The JSON store is the single source of truth for user config**, and every mutation re-broadcasts over SSE so all tabs converge.
- **The LLM gateway is a separate process** the daemon proxy treats as a generic OpenAI endpoint — swappable by changing `settings.gateway.baseUrl`.
- **Native inputs are untrusted.** Ports, app paths, and URLs from config are validated before being handed to `lsof`/`open`.
