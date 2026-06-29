# PLAN.md — Phased Build Plan

**Portyx: a slick custom Safari new-tab dashboard for this Mac, backed by an always-on local daemon that maps the machine (localhost services, Now Playing, app launch, weather) and hosts a shared OpenAI-compatible LLM gateway.**

> Source of truth for *what to build next*. Refine a phase with `/plan`, build it with `/phase N`. `[x]` means done *and* verified *and* committed.

## Guiding Principles

- Ship fast, iterate. It's a personal tool — but it must clear the north-star bar below.
- **Performance is a feature.** Always-on + a new-tab page: the daemon idles near-zero CPU, the SPA paints fast, no busy polling (SSE push + sane intervals).
- The core IP is the **localhost monitor + the slick glass dashboard** — get those excellent; everything else can be rough first.
- No feature creep. Not in the current phase → it doesn't exist. Post-MVP ideas go to the bottom.
- The daemon is the only native surface and binds to localhost only.

**North-star test:** *Open a Safari tab → the dashboard paints near-instantly, every widget reflects the real live state of this Mac, and it looks like something you'd pay for — not AI-generated.*

## Model Usage Guide

| Model | When to use | Cost |
|---|---|---|
| **Opus** | Architecture, the SSE/state design, native shell-out integration (lsof/nowplaying/open), the design system, debugging subtle issues | $$$ |
| **Sonnet / cheaper** | CRUD routes, UI from established patterns, settings forms, refactors, tests | $ |

---

## Phase 0 — Project setup

Goal: a running, committable monorepo skeleton. Do this once.

- [x] Init Bun workspaces: `apps/web`, `apps/daemon`, `packages/shared`; root scripts (`dev`, `dev:web`, `dev:daemon`, `build`, `test*`, `lint`) wired with `concurrently`-style parallelism (Opus picks the leanest runner)
- [x] Scaffold `apps/web` with `bun create vite` (React + TS), add Tailwind + shadcn/ui (init, base tokens), Zustand, TanStack Query, Lucide; path alias `@web/*`
- [x] Scaffold `apps/daemon`: minimal Hono server with `GET /api/health`, `@daemon/*` alias; runs under `bun --watch`
- [x] `packages/shared`: first shared type + barrel `index.ts`; wire `@shared/*` alias in both apps
- [x] Vite dev proxy `/api` → daemon:3000; confirm web↔daemon talk in dev
- [x] Replace `tests/smoke.test.ts` with a real `/api/health` test and a web render test
- [x] `bun run lint` and `bun run test` pass clean
- [x] First commit: working skeleton

## Phase 1 — Daemon foundation & always-on

Goal: a durable, always-on daemon that persists config and serves the SPA. *(Opus: store + SSE + launchd; Sonnet: routes.)*

- [x] JSON config store: read/write `~/Library/Application Support/portyx/config.json`, typed via `@shared`, atomic writes, sensible defaults
- [x] `/api/config` GET + PATCH (validated at the edge); broadcast changes over an SSE channel (`/api/events`) so all tabs converge
- [x] Serve the built SPA from the daemon in prod (single origin on :5050); CORS only for the dev origin
- [x] `ops/launchd/*.daemon.plist` template + `ops/install.sh` (build SPA → install/reload agent → logs to `~/Library/Logs/portyx/`)
- [x] Document the Safari "Homepage" setup in DEVOPS (verify it actually takes over the new tab)
- [x] Tests: config store round-trip, PATCH validation, health

## Phase 2 — LLM gateway (claude-code-proxy + Caddy)

Goal: a working OpenAI-compatible endpoint, built alongside so later AI widgets have something real to call. *(Opus.)*

- [x] Build `claude-code-proxy` from source; binary into `ops/bin/`; note the CC BY-NC-SA non-commercial constraint in DECISIONS (done) + DEVOPS
- [x] `ops/launchd/*.gateway.plist`: run the proxy on `localhost:8787` with bearer token + model mapping (opus/sonnet/haiku) from env
- [x] `ops/Caddyfile`: TLS + reverse-proxy a hostname → `:8787`; reload + document. *(Only needed for LAN/remote access — the local SPA can call `:8787` directly, so don't block this phase on cert/hostname setup; Caddy earns its keep with the post-MVP off-LAN exposure.)*
- [x] Verify end-to-end with `curl` (non-stream + SSE stream) using the bearer token
- [x] DEVOPS section finalised (build, secrets, verify, optional tunnel exposure)

## Phase 3 — Dashboard shell & design system

Goal: the SLICK foundation — bento glass over a gradient wallpaper, clock, search. *(Opus — this sets the visual bar.)*

- [x] Wallpaper layer: daemon serves images from `WALLPAPERS_DIR` — **downscaled + cached web-optimised** (source files run several MB; raw serving breaks the instant-paint goal); SPA renders full-bleed with scrim; settings-selectable, optional slow rotation
- [x] Glass card primitive + bento grid layout matching the reference (left rail / centre stack / right rail); design tokens per DESIGN.md
- [x] Clock + greeting tile (live time, "Good morning, Luke" by time of day, date) — the centrepiece, self-hosted fonts
- [x] Search tile (Google query or open-as-URL detection)
- [x] Theme store (dark default + light toggle), `prefers-reduced-motion` / reduce-transparency honoured; staggered entrance + wallpaper drift
- [x] Visual check against DESIGN.md anti-AI bar; tests for time/greeting + URL-vs-query logic

## Phase 4 — Localhost services monitor (left panel)

Goal: the core IP — live view of what's running on localhost, pinnable. *(Opus: probing + SSE.)*

- [x] Daemon: `lsof -iTCP -sTCP:LISTEN` discovery of listening ports + TCP-connect health probe; HTTP HEAD/GET for title/favicon where available
- [x] Status engine: per-service online/offline, pushed over SSE on change (no client polling); cheap interval, debounced
- [x] `/api/services` CRUD: pin/add (port + optional name), rename (override), remove; persisted to the JSON store
- [x] Frontend services rail: list with status dots, name/port/icon, add + edit + remove, online/offline states matching the mockup
- [x] Tests: lsof parser, probe logic, name-override precedence

## Phase 5 — Shortcuts (right panel + pinned row)

Goal: custom launches — open URLs *or* native apps, fully customisable. *(Sonnet, Opus for the launch/fetch bits.)*

- [x] Daemon: favicon + title fetch for URL shortcuts (cache to disk); `open <url>` / `open -a <app>` launcher with input validation
- [x] `/api/shortcuts` CRUD: kind (`url`/`app`), target, name/icon override, category, pinned flag
- [x] Frontend shortcuts rail: categorised grid (Development/Work/Social/Media/Tools…), tiles with brand-coloured icons, add/edit (name override wins), launch on click
- [x] Pinned quick-launch row in the centre column
- [x] Tests: url-vs-app dispatch, override precedence, favicon fallback

## Phase 6 — Now Playing

Goal: native macOS media on the dashboard with transport controls. *(Opus — defensive parsing of `nowplaying-cli`.)*

- [x] Daemon: `nowplaying-cli` wrapper — current title/artist/album/artwork; play/pause/next/previous; empty-state handling
- [x] `/api/nowplaying` GET + control POST; push track changes over SSE
- [x] Frontend Now Playing tile: artwork, metadata, transport controls, smooth cross-fade on track change
- [x] Tests: parser against sample outputs incl. nothing-playing

## Phase 7 — Weather

Goal: real local weather + daily forecast row. *(Sonnet.)*

- [x] Daemon: Open-Meteo proxy (current + daily), light cache; location from config (label + lat/lon), optional geocoding lookup
- [x] `/api/weather` GET keyed by configured location
- [x] Frontend weather tile: current temp + the multi-day forecast row (icons/highs/lows) from the mockup
- [x] Tests: response mapping, cache behaviour, location change

## Phase 8 — Controls panel & settings

Goal: the settings surface tying it together. *(Sonnet.)*

- [x] Controls strip (top-centre): theme toggle, quick toggles, link into settings
- [x] Settings: wallpaper picker, weather location, refresh intervals, gateway base URL, manage services & shortcuts
- [x] Everything persists via `/api/config` and live-updates over SSE
- [x] Tests: settings round-trip + live propagation

## Phase 9 — AI assistant widget

Goal: wire the dashboard to the Phase 2 gateway. *(Opus.)*

- [x] Minimal OpenAI client in the SPA pointing at `VITE_GATEWAY_URL` with the bearer token; SSE streaming. *(MVP is localhost-only, so a token in the bundle is contained to this Mac. If/when the gateway is exposed off-LAN — see post-MVP — move the token server-side by proxying AI through the daemon, so it never ships in the browser.)*
- [x] Ask-bar / assistant tile: prompt → streamed response, model selector (opus/sonnet/haiku), graceful gateway-down state
- [x] Tests: client request shaping, stream parsing, error/empty states

---

## Later / post-MVP

- Auto-rotate wallpapers on a schedule; per-time-of-day wallpaper.
- Service actions (start/stop/restart known dev servers) — needs a safe command registry.
- Keyboard-first command palette (⌘K) over shortcuts + services + search.
- Expose the gateway off-LAN via the existing Cloudflare Tunnel (+ Caddy TLS) — at which point move the AI bearer token server-side (proxy through the daemon) so it never ships in the browser bundle.
- Calendar / unread / system stats tiles.
- Multi-machine: point the daemon at remote hosts.
