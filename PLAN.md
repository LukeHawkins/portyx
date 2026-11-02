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

> **Evolving mission (from Phase 15 on):** portyx started as a personal tool and is becoming a **shareable base others fork and hyperpersonalize with AI** (see the *Sharing track* below). The MVP principles above still hold for *my* build; the sharing track adds three more — **AI-legibility, design coherence, clean upgrades** — and reframes "for this Mac" as "for *your* Mac." It stays **free and open-source**; monetization, if ever, is an opt-in layer decided post-adoption (see Later / post-MVP).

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

Goal: native macOS media on the dashboard with transport controls. *(Opus — defensive parsing of `media-control` JSON.)*

- [x] Daemon: `media-control` wrapper (was `nowplaying-cli`, swapped after it broke on macOS 15.4+) — current title/artist/album/artwork; play/pause/next/previous; empty-state handling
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

## Phase 10 — Hardening & performance pass

Goal: close the gaps surfaced by the full-build review — one real correctness bug, the idle-CPU wins that make the daemon truly near-zero when no tab is open, input hardening, and the test gaps. *(Opus — most of this is the subtle SSE/poll-loop and native-input surface; the QueryClient and validation bits are Sonnet-trivial if splitting.)*

> Every box: fix it, add/extend a co-located test that would have caught it, keep docs in sync (`ARCHITECTURE.md` / `DECISIONS.md` for the polling-gate and write-serialization design), commit per task. `bun run test` + `bun run typecheck` + `bun run lint` green before each commit.

### Correctness

- [x] **Serialize SSE writes per stream** — `apps/daemon/src/routes/events.ts:50`. The bus listener does fire-and-forget `void stream.writeSSE().catch()` while the heartbeat loop separately `await`s `writeSSE` on the *same* writer; two monitors publishing in the same tick (e.g. `services` + `nowplaying`) overlap writes on one writer and can corrupt SSE framing — and the `.catch(()=>{})` hides it. Fix: funnel **all** writes for a stream (initial snapshots, bus events, heartbeat) through a single serialized promise chain (a per-stream write queue), so writes can never interleave. Also call `unsubscribe()` on the first write failure, not only via `onAbort` (`events.ts:51`), so a wedged-but-not-aborted client stops accumulating `publish()` work. Test: drive two near-simultaneous `bus.publish` calls into a fake stream and assert frames are whole and ordered.

- [x] **Shape-validate persisted `services`/`shortcuts`, not just the outer array** — `apps/daemon/src/services/config-store.ts` `withDefaults` (~`:93`). Today only `Array.isArray` is checked, so a hand-edited/drifted `config.json` with `services: [null]` or a shortcut missing `id`/`kind`/`target` yields `undefined` fields that every monitor then iterates (`service-monitor.ts:91`, `shortcut-monitor.ts`). Fix: validate each element's shape in `withDefaults` and **drop** malformed entries (don't throw — the daemon must still boot). Test: load a config with one good + one malformed entry per array, assert only the good ones survive.

### Performance (the idle-CPU wins)

- [x] **Gate the poll loops on SSE subscriber count** — biggest real-world win. All three monitors (`service-monitor`, `nowplaying-monitor`, `weather-service`) currently scan every ~5s 24/7 even when no browser tab is open (the common case for a new-tab page). `EventBus` already exposes `.size` (`event-bus.ts:28`). Fix: when subscribers drop to 0, pause the service + now-playing loops (weather can keep its long interval or also pause); on first `subscribe()` kick an immediate refresh and resume. Wire `EventBus` to notify on first-subscribe / last-unsubscribe (e.g. callbacks or a tiny emitter) rather than monitors polling `.size`. Land this **together with** the PollLoop refactor below — that's its natural home. Document the gate in `ARCHITECTURE.md`. Test: subscribe → assert loop ticks; unsubscribe last → assert it goes idle; re-subscribe → assert immediate refresh.

- [x] **Fix the web `QueryClient` defaults** — `apps/web/src/main.tsx:7` is a bare `new QueryClient()`, so `refetchOnWindowFocus: true` + `staleTime: 0` refires all six queries against the daemon on **every refocus** of the always-open tab, even though SSE already owns freshness. Fix: `new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, refetchOnWindowFocus: false, retry: <sane> } } })`. The initial `queryFn` stays the cold-load seed; SSE deltas drive updates via `setQueryData`. Verify tiles still cold-load and still live-update over SSE.

- [x] **Clamp configurable intervals to a ceiling** — `apps/daemon/src/routes/config-validation.ts:57` only enforces `>= 250ms`. A `PATCH {"intervals":{"services":250}}` makes the daemon scan 4×/s forever. Fix: raise the floor to ~1000ms and add a per-key ceiling (e.g. `services`/`nowPlaying` ≤ a few minutes, `weather` ≤ ~6h); reject or clamp out-of-range. Extend `config-validation.test.ts` with below-floor and above-ceiling cases.

- [x] **Probe IPv4 first, fall back to IPv6** — `apps/daemon/src/services/port-probe.ts:115` opens **both** `127.0.0.1` and `::1` sockets for every probed port every cycle; a v4-only service eats the full 800ms `::1` timeout (socket + armed timer) every tick. Fix: try `127.0.0.1` first and only attempt `::1` on failure (keeps the IPv6-only dev-server case working, trading a little latency on that rarer path for far less socket/timer churn). Keep the existing tests green; add one asserting v6 isn't dialed when v4 succeeds.

- [x] **(Optional) Drive the Now Playing progress bar without a 2 Hz React re-render** — `apps/web/src/components/tiles/now-playing-tile.tsx:199`. The `setTick` 500ms interval re-renders the whole tile twice a second while playing. It's correct and cleaned up, but it's the hottest idle render path. Consider a CSS-animated bar (or gate the re-render to only when the displayed `m:ss` second changes). Low priority — only if chasing the last bit of idle cost.

### Input hardening (low risk on loopback, cheap to close)

- [x] **Restrict `gateway.baseUrl` to http/https** — `apps/daemon/src/routes/config-validation.ts:71` accepts any scheme that `new URL()` parses (`file:`, `javascript:`). Mirror `launchArgs` (`shortcut-launch.ts:41`): reject non-`http(s)`. Test in `config-validation.test.ts`.

- [x] **Don't follow redirects on the localhost meta/favicon probes** — `apps/daemon/src/services/port-probe.ts:155` and `shortcut-icons.ts` (`cacheIcon`) use `redirect: "follow"`; a hostile/buggy local service could redirect the daemon's fetch elsewhere (limited SSRF; the daemon is the trust boundary). Fix: `redirect: "manual"` with a small bounded hop count, or restrict the localhost probe to same-origin. Keep the meta/icon tests green.

- [x] **Serialize `ConfigStore` writes (lost-update window)** — `config-store.ts` mutators do read-modify-write on a shared in-memory cache with no locking, so two concurrent route calls (add shortcut + patch settings) last-writer-wins the whole document. Rare for one user, but real. Fix: serialize mutations through a promise-chain/mutex. Same pattern guards `ShortcutIcons.persist` (`shortcut-icons.ts:98`). Test: fire two concurrent mutations, assert both land.

### Refactor

- [x] **Extract a shared `PollLoop` helper** — `ServiceMonitor`, `NowPlayingMonitor`, and `WeatherService` each reimplement the identical self-scheduling `start()/stop()/tick()` loop (re-check `running` after await, clear timer on stop). DRY into one small helper (`apps/daemon/src/services/poll-loop.ts`) and make it the home for the subscriber-gating from the perf section. Keep behaviour identical; the three monitors' existing tests should pass unchanged. Co-locate a `poll-loop.test.ts` (idempotent start, no overlap, clean stop, no leaked timer).

### Tests (close the gaps the review found)

- [x] **Test `use-daemon-events.ts`** — the SSE hook is the heart of the live channel and currently has no test. While there, **guard each per-event `JSON.parse`** (`use-daemon-events.ts` listeners) in try/catch so one malformed `data` frame can't throw in the handler and silently drop the delta; add `source.onerror` to track connection state for an offline indicator. Test: feed good + malformed frames via a fake `EventSource`, assert good deltas apply and a bad frame is swallowed.

- [x] **Reset image-error state when the source URL changes** — `apps/web/src/components/tiles/shortcuts-tile.tsx` `ShortcutIcon`: after a load failure the fallback glyph sticks even if `iconUrl` is later edited (no remount key, unlike Now Playing's keyed artwork). Fix: key the `img`/component on `shortcut.iconUrl` or reset `failed` in an effect on URL change. Add a test.

- [x] **Add a route test for `wallpapers.ts`** (currently untested) — at minimum the happy path + the `basename` path-traversal rejection (`wallpaper-store.ts:81`), so that guard is locked down by a test.

---

## Phase 11 — Utility shortcuts & assistant modal

Goal: replace the always-visible AssistantTile bento card with a `utility` shortcut kind; clicking a utility shortcut opens a modal. The AI assistant is the first built-in utility, living in the shortcuts grid like any other shortcut.

- [x] Add `"utility"` to `ShortcutKind` in `packages/shared/src/config.ts`; update `isValidShortcut` in `config-store.ts` to accept the new kind so existing utility shortcuts survive a config reload
- [x] Daemon: accept `utility` in shortcut validation (skip URL/app target check); return 400 in the launch route for utility shortcuts (`code: "client_launch"`) — the frontend never calls launch for utilities, this is a safety net
- [x] Update `deriveShortcutName` in `shortcut-monitor.ts` to handle `utility` kind (return target as-is as the fallback name); `toView`/`warm` already skip non-url kinds
- [x] Add `apps/web/src/lib/utilities.ts` — the static built-in utilities registry (`{ id, name, icon, description }[]`); assistant is the first entry
- [x] Add `openModal / openModalById / closeModal` to the Zustand UI store; `App.tsx` reads it and renders the appropriate modal component
- [x] Convert `assistant-tile.tsx` → `assistant-modal.tsx`; wrap the existing chat UI in `FormModal` at `max-w-2xl`; update the test import
- [x] ShortcutsTile: intercept click for utility shortcuts — dispatch `openModalById(shortcut.target)` instead of calling the launch API; update `ShortcutForm` to add a "Utility" third kind with a utility picker (pre-fills name + icon from the registry)
- [x] Remove `AssistantTile` from `Dashboard`; update the comment
- [x] Tests: validation accepts utility kind and skips target check; launch route 400s for utilities; utility click dispatches modal open not API call

---

## Phase 12 — To-do list synced with Apple Reminders

Goal: a low-friction to-do list in the top-left of the dashboard, two-way synced with the macOS **Reminders** app (and thus iPhone over iCloud). Cache-first: a local flat-JSON store is the UI's source of truth (instant adds/toggles); a background sync writes through to Reminders and polls it for external changes. The daemon reaches Reminders via injection-safe `osascript`/JXA — Reminders' scripting bridge is cold-slow (~10s) but warm-fast (~0.3s), which is *why* the UI never blocks on it (DECISIONS.md). The left rail splits in half — to-dos on top, localhost services below.

- [x] Shared contract: `packages/shared/src/todos.ts` (`TodoItem`, `TodosResponse`), `todos` SSE event in `events.ts`, barrel export
- [x] Reminders bridge: `apps/daemon/src/services/reminders.ts` — injection-safe JXA (list/create/setCompleted/setTitle/remove) via `osascript`, user input passed as argv never interpolated; pure parse fns + spawn wrapper with timeout; tests
- [x] Local store: `apps/daemon/src/services/todo-store.ts` — `todos.json` (mutex + atomic write, defaults validation) mirroring `ConfigStore`; CRUD + `reconcile(pulled)` merge (Reminders authoritative for mapped items, `pending` items shielded); tests
- [x] Sync engine: `apps/daemon/src/services/todo-sync.ts` — optimistic local mutation → serialized async write-through → activity-gated poll/reconcile → SSE; constructed inert (no timers)
- [x] Routes: `apps/daemon/src/routes/todos.ts` + `todo-validation.ts` (GET/POST/PATCH/DELETE + force-refresh); wire into `app.ts`, `index.ts` (activity gate), `events.ts` (connect snapshot); tests via `app.request` with a fake Reminders probe
- [x] Web: `api.ts` client fns, `use-daemon-events.ts` `todos` handler, `todo-tile.tsx` (low-friction add, toggle, delete, optimistic, sync affordance); tile test
- [x] Layout: split the left bento column into top (to-do) / bottom (services) in `dashboard.tsx` + `index.css`; DESIGN.md update
- [x] Docs: ARCHITECTURE (data flow + module map), DECISIONS (Reminders-sync model, cache-first, launchd TCC), DEVOPS (one-time Reminders/Automation grant for the daemon)

---

## Phase 13 — Meeting Notes utility

Goal: a one-shot "paste a transcript → tidy meeting notes" tool, built on the Phase 11 utility-modal pattern (a `utility` shortcut opens a modal). Like the AI Assistant it talks to the LLM gateway directly (`lib/llm.ts`); unlike it, there is no conversation — a hidden system prompt turns the transcript into Summary / Discussion / Decisions / Action items, streamed back, with a copy-to-clipboard. All state is component-local so closing the modal discards everything (ephemeral by design). No daemon or shared-contract changes. *(Sonnet — established pattern.)*

- [x] Registry: add the `meeting-notes` entry to `apps/web/src/lib/utilities.ts` (`lucide:FileText`), so it's pickable as a utility shortcut
- [x] Modal: `apps/web/src/components/modals/meeting-notes-modal.tsx` — transcript textarea, model select (default `sonnet`, switchable), hidden system prompt, streamed notes, Stop/abort, copy button; injectable `streamFn` for tests
- [x] Wire into `App.tsx` (`openModal === "meeting-notes"`); ShortcutsTile already dispatches `openModalById` for utility shortcuts
- [x] Tests: empty disables submit, transcript sent as user message under the system prompt, Generating/Stop while streaming, graceful inline gateway-error
- [x] Docs: this entry + ARCHITECTURE (gateway-direct utility modals)

---

## Phase 14 — Prod instant-open performance (icon-catalog split + compressed/cached asset serving)

Goal: make the **production** new-tab open feel instant on every open, without losing the full icon picker. Today the prod bundle ships **~6.8 MB of JS** and the daemon serves it uncompressed with no cache headers. Two independent culprits, both fixable without changing what the user can do:

1. The entire **`lucide-react`** catalog (~1,500 components, the bulk of the 1.2 MB main chunk) and, conditionally, the **5.5 MB `simple-icons`** package load on **first paint**, because `shortcuts-tile.tsx` — on the Dashboard's eager path — statically imports the full `LUCIDE_ICONS` map (`lib/lucide-icons.ts`), the `useSIIcon` loader (`lib/si-icons.ts`), and `IconPicker`. You cannot tree-shake `LUCIDE_ICONS[runtimeSlug]` — the bundler can't know which keys you'll hit — so the fix is architectural, not a bundler flag: **stop shipping icon catalogs to the browser at all — the daemon resolves any icon to SVG (it's the icon authority, like it already is for favicons), the browser renders that SVG, and even the picker browses via the daemon instead of a bundled catalog.**
2. The daemon serves the raw `dist/` via `serveStatic` (`app.ts:110`) with **no compression and no `Cache-Control`**, so every new-tab open re-fetches and re-parses the full bundle instead of serving from immutable cache.

**North-star:** steady state (icons already picked, assets already fetched once) → the tab paints with **zero icon-catalog JS in the bundle at all** and **zero daemon round-trip for assets**. The full icon browse still works — the daemon serves the catalog + per-icon SVGs on demand only when someone opens the add/edit form.

*(Opus — the icon-resolution architecture and the static middleware are the subtle bits; the picker UI refactor is Sonnet-trivial once the data source is in place.)*

> Every box: implement it, add/extend a co-located test, keep docs in sync (`ARCHITECTURE.md` for the icon-resolution data flow and the static-serving layer; `DESIGN.md` if any icon rendering visibly changes; `DECISIONS.md` for the "daemon is the icon authority / render pre-resolved SVG" decision and the "presentation stays out of user config" rationale). `bun run test` + `bun run typecheck` + `bun run lint` green before each commit. Commit per task.

### Part A — Icon catalog: resolve-on-daemon, render-as-SVG, picker-via-daemon

The unifying idea: **the daemon is the icon authority end-to-end.** It resolves every structured icon (`lucide:Name`, `si:slug`) to an SVG string + color, serves the resolved icon in `ShortcutView` for the dashboard, and serves the browse catalog + per-icon SVGs for the picker. The browser bundles **no** icon catalog at all — not the dashboard hot path *and* not the picker (so `simple-icons` leaves the web bundle entirely; `lucide-react` stays only for the handful of statically-imported chrome icons). This is the same philosophy the app already uses for favicons and everything native: the daemon resolves, the browser renders. Config keeps `icon: "lucide:Pin"` as the source of truth — the SVG is a derived artifact, never user data, so it stays re-resolvable when the packages bump.

Resolution is a **local file read**, not a network fetch (unlike favicons), so it's sub-millisecond and needs no disk cache — an in-memory memo is enough. Verified package shapes: `simple-icons@16.24.1` ships ready-to-use raw `icons/<slug>.svg` files (~800 B each, `currentColor`, no barrel) plus a 444 KB `data/simple-icons.json` (slug/title/**hex**, but *no* svg geometry — it's the color source); `lucide-static@1.23` ships raw `icons/<kebab>.svg` files. Neither the 5.5 MB `simple-icons` JS barrel nor `lucide-react`'s component set is ever loaded to resolve or browse.

- [ ] **Shared contract** — add resolved icon fields to `ShortcutView` in `packages/shared/src/shortcuts.ts`: `iconSvg?: string` (raw `<svg>…</svg>` markup) and `iconColor?: string` (Simple Icons' brand hex; absent for Lucide, which inherits `currentColor`). Document that `iconSvg` is a daemon-resolved artifact taking precedence over `iconUrl` for rendering. Leave `Shortcut.icon` (config) untouched — still the source of truth.

- [ ] **Daemon icon resolver** (`apps/daemon/src/services/icon-resolver.ts`, new) — an in-memory, memoized resolver from an `icon` string to `{ svg, color? }`. No disk cache (resolution is a local file read, so the `ShortcutIcons` favicon-cache machinery isn't warranted here):
  - `si:<slug>` → read the raw markup from `simple-icons`' `icons/<slug>.svg` (resolve the package dir via `import.meta.resolve`/`require.resolve`, then `Bun.file(...).text()`), and take `iconColor` from `data/simple-icons.json` (parsed once, held as a small `slug → hex` map — 3,446 short entries, negligible resident memory; ~67 ms one-time parse). **Never** import the `simple-icons` barrel or `./icons` (both pull the full ~5.5 MB JS). Guard the slug (`^[a-z0-9-]+$`) before touching the path.
  - `lucide:<Name>` → map PascalCase → kebab (`SkipForward` → `skip-forward`) and read `lucide-static`'s `icons/<kebab>.svg` (add `lucide-static` as a daemon dep — data-only, no React); no `iconColor` (inherits `currentColor`). Guard the name (`^[A-Za-z0-9]+$`) and drop unknowns (missing file → no throw).
  - Move `simple-icons` from `apps/web` to `apps/daemon` deps; add `lucide-static` to `apps/daemon`.
  - Tests: `si:` returns the raw file's markup + the correct hex and never imports the barrel; `lucide:` resolves from lucide-static; unknown slug/name resolves to nothing (no throw); malformed slug/name is rejected; second call is served from the memo (no re-read).

- [x] **Daemon catalog + icon routes** (`apps/daemon/src/routes/icons.ts`, new) — feed the picker without bundling anything client-side: *(Shipped as: `apps/daemon/src/routes/icons.ts` + `services/icon-catalog.ts`: `GET /api/icons/search?set=&q=&limit=` and `GET /api/icons/<set>/<name>.svg`, security headers, ETag; contract in `packages/shared/src/icons.ts`))*
  - `GET /api/icons/catalog` → `{ lucide: string[], si: { slug: string; title: string; hex: string }[] }` — Lucide names from `readdir`-ing `lucide-static/icons`, Simple Icons metadata from `data/simple-icons.json`. This is the only catalog data the browser ever loads, and only when the picker opens; serve it with a long-cache header and gzip it in-handler (or via Hono's `compress` middleware on `/api` — Part B's precompression only covers static `/assets`, not route responses): ~444 KB → tens of KB, fetched once then cached.
  - `GET /api/icons/si/<slug>` and `GET /api/icons/lucide/<name>` → the resolved SVG (via the resolver), `content-type: image/svg+xml`, `Cache-Control: public, max-age=31536000, immutable` (structured icons never change under a fixed slug/name). The picker lazy-loads these per rendered icon.
  - Wire into `app.ts` under `/api`. Tests via `app.request`: catalog shape, a known `si:`/`lucide:` svg 200s with immutable cache headers, an unknown one 404s.

- [ ] **Wire resolution into the monitor + warm on load** — `apps/daemon/src/services/shortcut-monitor.ts`: fold `iconSvg`/`iconColor` into `toView`, resolving via the icon-resolver, and **warm** it when config loads/changes (as favicons already warm) so the SSE connect-snapshot and `/api/shortcuts` already carry `iconSvg` — no post-paint flash in steady state. Resolution is synchronous-cheap, but keep warming off the request path so daemon boot / the first snapshot never blocks on it; an unresolved icon simply omits `iconSvg` and the tile shows its glyph until the resolved view arrives over SSE (the favicon UX). Extend the monitor test: a resolved `iconSvg` lands in the view; an unknown icon degrades to the glyph.

- [x] **Dashboard renders SVG, drops the catalogs** — `apps/web/src/components/tiles/shortcuts-tile.tsx` `ShortcutIcon`: render from `shortcut.iconSvg` (+ `iconColor`) via the existing `dangerouslySetInnerHTML` path, and **delete the static imports of `LUCIDE_ICONS` (`lib/lucide-icons.ts`) and `useSIIcon` (`lib/si-icons.ts`) from this file** — the hot path must reference neither catalog. Precedence: `iconSvg` → `iconUrl`/favicon → letter glyph. Keep the Phase-10 `iconUrl`-change reset. Update the tile test to render from `iconSvg`. *(Shipped as: `ShortcutIcon` renders `<img src="/api/icons/si/<slug>.svg">` / a CSS mask for Lucide via `ui/daemon-icon.tsx`; no `iconSvg` field in `ShortcutView`))*

- [x] **Picker becomes a lazy, daemon-backed chunk** — make `IconPicker` a `React.lazy` import in `shortcuts-tile.tsx`, mounted behind `Suspense` only when the add/edit form opens. Inside, fetch `/api/icons/catalog` once for the searchable list; render a **search-filtered** grid (only matched icons render — bounding it to a handful in the common case) and load each rendered icon's SVG from `/api/icons/{si,lucide}/<id>` (browser-cached immutable, so each is fetched at most once ever across all opens). If a filter can still render a very long list, window the grid (render only on-screen rows) so the request/DOM count stays bounded. Keep the current UX (search, click-to-select) and still emit `IconPickerValue` `{ icon: "lucide:Name" | "si:slug", iconUrl }`; SVG resolution stays the daemon's job. `lucide-react` remains **only** for the statically-imported chrome icons (`Search`, `X`, `Pin`, …), which tree-shake fine. *(Shipped as: daemon-backed via search; not `React.lazy`, since the picker no longer holds a catalog))*

- [x] **Delete the eager catalog modules** — remove `lib/lucide-icons.ts` and `lib/si-icons.ts` (nothing imports them once the picker is daemon-backed), so `import * as LucideIcons` / `import("simple-icons")` can never re-enter the bundle. Drop `simple-icons` from `apps/web` `package.json`. Post-build check: `dist/assets/*.js` contains neither catalog anywhere, and no chunk imports `simple-icons`. *(Shipped as: `lib/lucide-icons.ts` and `lib/si-icons.ts` deleted; `simple-icons` dep moved to the daemon, `apps/web/package.json` still to drop))*

- [x] **Verify the bundle win** — after Part A, re-measure `dist/`: the `simple-icons` chunk (5.5 MB raw / 1.86 MB brotli) is **gone entirely**, and the main entry chunk drops substantially (full Lucide catalog gone). The picker requests only `/api/icons/*` from the daemon, never a bundled catalog. Record before/after sizes in the commit message / `ARCHITECTURE.md`. *(Shipped as: main chunk 1,016 kB / 272 kB gzip → 358 kB / 110 kB gzip; no chunk over 500 kB))*

### Part B — Compressed, cache-immutable asset serving

The dominant repeat-open win is **`Cache-Control: immutable`**: content-hashed assets never change, so the browser serves them from cache with no daemon round-trip at all. Compression is the secondary win (fewer bytes off disk + wire). Both live in the daemon's prod static path.

- [ ] **Emit precompressed assets at build** — after `vite build`, write `.br` (and `.gz`) siblings for each `dist/assets/*.{js,css}` and `dist/index.html`. Prefer a tiny post-build step using Bun's built-in zlib (brotli + gzip) over adding a Vite plugin, to stay lean (`STACK.md` ethos); wire it into the `build` script so `bun run build` produces them. Skip files that don't shrink. (Brotli of the current main chunk is ~254 KB vs 1.2 MB raw — and smaller still after Part A.)

- [ ] **Content-negotiated, cache-aware static middleware** — replace the bare `serveStatic` in `apps/daemon/src/app.ts` (prod branch, `:108`) with a small static handler that:
  - For `/assets/*` (hashed filenames): honor `Accept-Encoding` — serve `<file>.br` with `Content-Encoding: br` when the client accepts brotli, else `.gz`, else raw; always set `Vary: Accept-Encoding`, the correct `Content-Type`, and `Cache-Control: public, max-age=31536000, immutable`.
  - For `index.html` and the SPA fallback: serve (optionally compressed) with `Cache-Control: no-cache` (revalidate), so a new deploy's new asset hashes are always picked up while assets themselves stay immutable.
  - Preserve the existing behavior: `/api/*` unknown → real 404; everything else → SPA `index.html`. Keep it localhost-only; this is static file serving, no new trust surface.
  - Tests (via `app.request`): `.br` served when `Accept-Encoding: br` and the sibling exists; raw fallback when it doesn't or the client won't accept it; `immutable` on `/assets/*`; `no-cache` on `index.html`; `/api/*` 404 and SPA fallback unchanged.

- [ ] **Docs + verify** — `ARCHITECTURE.md`: the icon-resolution data flow (config `icon:` → daemon in-memory resolver → `ShortcutView.iconSvg` for the dashboard + `/api/icons/*` for the picker → browser renders SVG, catalog never bundled) and the compressed/immutable static layer. `DECISIONS.md`: why the daemon is the icon authority and why resolved SVG never enters user config. Manually verify a prod build (`bun run start`): first open paints shortcuts with correct icons and no post-paint flash; the picker opens, fetches `/api/icons/catalog`, and browses the full catalog; second open serves assets from cache (DevTools: `304`/from-cache, `content-encoding: br`).

### Part C — (Optional, last-mile) Inline the initial data snapshot into the HTML

Not SSG of *markup* — that's a non-starter here (nothing static exists at build time; every tile is live machine state, and SSR+hydration would only add cost and a guaranteed clock hydration-mismatch). This is SSG of *data*: the daemon already serves `index.html` **and** already builds a full live snapshot for every SSE connect (`events.ts`), so it can inline that snapshot into the HTML at serve time. The SPA seeds its query cache from it and paints **real content on the first render** — no six cold-load round-trips, no loading-skeleton flash. Only worth doing once Parts A/B have made the bundle small; skip if the perceived paint is already instant.

- [ ] **Daemon injects the snapshot** — in the prod `index.html` handler (`app.ts`), read the HTML as text and splice in a `<script>window.__PORTYX__ = {…}</script>` (JSON-safe-escaped: neutralize `<`/`</script>` and U+2028/2029) built from the **same** snapshot the SSE connect uses (`events.ts`) — services, shortcuts (with the Part-A `iconSvg`), nowPlaying, weather, todos, config. Keep the HTML `Cache-Control: no-cache` (already so) since the payload is per-request and live. Guard cost: the daemon holds this in memory, so it's a string splice, not work. Test: the handler emits a parseable `__PORTYX__` with the expected keys and the payload is injection-safe.

- [ ] **SPA hydrates the cache from it** — before first render (in `main.tsx`), read `window.__PORTYX__` and `queryClient.setQueryData(...)` for each tile's query key (or pass as `initialData`), so the initial `queryFn` cold-load is skipped when a snapshot is present and tiles render real data immediately; `useDaemonEvents` then drives live updates as today. Fall back cleanly to the current cold-load path when the global is absent (dev, or a stale HTML). Test: with `__PORTYX__` present, tiles render seeded data and fire no initial fetch; absent, they cold-load as before.

- [ ] **Docs** — `ARCHITECTURE.md`: the data-inlining path (daemon snapshot → `window.__PORTYX__` → query-cache seed → SSE deltas) and an explicit note in `DECISIONS.md` on **why markup SSG/SSR was rejected** (no build-time content; hydration cost/mismatch on a localhost app that loads a tiny cached bundle in <100 ms), so it isn't re-litigated later.

---

# Sharing track — from personal tool to AI-customizable base

> These phases turn portyx from *my Mac's dashboard* into a **base others fork and hyperpersonalize with AI** (the dotfiles/"ricing" model — people make it theirs and show it off, no marketplace/plugin-sandbox). The north star for this track: *portyx is a scaffold whose job is to be maximally editable by an AI agent while staying visually coherent and cleanly upgradable.* Every phase serves one of those three — **AI-legibility · design coherence · clean upgrades**. Refine each with `/plan` before building; they're sequenced by dependency (15 first — it constrains the rest).

## Phase 15 — Core / userland seam & de-personalization

Goal: draw the one boundary that makes portyx forkable *and* upgradable — a bright line between **core** (runtime, plumbing, design primitives *I* own and downstream users `git pull`) and **userland** (widgets, layout, identity, data *they* own and I never touch). Today the two are fused: `dashboard.tsx` hardwires the exact tile set and positions, the launchd/config identifiers bake in `eu.lukehawkins`, and personal touches ("Good morning, Luke", `WALLPAPERS_DIR`) live in code/env rather than config. Until this seam exists, every fork freezes the day it's made. *(Opus — an architecture decision that constrains every later phase.)*

> Mostly *moving lines*, not adding features. The test it worked: a fork can change its widgets, layout, and identity entirely within userland, and still `git pull` core improvements with zero conflicts. Document the seam in `ARCHITECTURE.md` (a core-vs-userland table) and record the boundary rule in `DECISIONS.md` so it isn't re-litigated per widget.
>
> **Verify each box:** code changes land with co-located tests, `bun run test`/`typecheck`/`lint` green before each commit (CLAUDE.md), one commit per task. **Phase acceptance:** the identity grep/lint passes clean, and a *rehearsed upgrade* proves the seam — in a scratch clone, personalize userland (name, one widget, layout), commit, merge a simulated core change, and confirm zero conflicts and a clean boot.

- [ ] Define and document the seam: enumerate every file/dir as **core** or **userland** in `ARCHITECTURE.md`; add a `DECISIONS.md` entry — core is upgrade-safe, userland is fork-owned, nothing in core hardcodes a specific user, widget, or layout
- [ ] Move personal identity out of code into config: a `profile` block in `config.json` (`displayName`, greeting/locale prefs) consumed by the clock/greeting — `clock-tile.tsx` currently hardcodes the name; no user's name may remain in source
- [ ] Parameterize machine/identity constants: the `eu.lukehawkins.portyx.*` launchd labels, the `portyx` config/cache dir names, and `WALLPAPERS_DIR` become install-time values (already half-done via sed placeholders in `ops/install.sh` — extend to the reverse-domain prefix and default wallpapers to a userland path, never `/Users/l.hawkins/...`)
- [ ] Establish a userland home core never overwrites (custom widgets + layout/config overrides), merge-friendly so personalization survives a core pull; decide and write down the update mechanism (fork+rebase vs. template repo vs. overlay dir)
- [ ] Guard the seam: grep for `l.hawkins`, `lukehawkins`, hardcoded `/Users/…`, "Luke" — nothing user-specific remains in core; add a small lint/test that fails if a personal-identity token reappears in core
- [ ] Config forward-compatibility: pulling a core update must never break an existing user's `config.json`. New core fields (the `profile` block, Phase-17 `layout`, Phase-16 backend config) land with safe defaults via `config-store.ts` `withDefaults`; add a schema `version` + a tiny migration step so old configs upgrade cleanly rather than being dropped. Test: an old-shape config loads, gains new defaults, and keeps the user's data

## Phase 16 — Fresh-machine bootstrap & first run

Goal: portyx installs and runs beautifully on **someone else's** Mac with nothing configured — no wallpapers dir, no shortcuts, no gateway, no Reminders grant. Today several paths assume this machine is already set up (the installer warns then serves broken wallpapers; the AI features are entangled with a Claude Code login you can't ship). A first-time user should get a coherent, gorgeous empty-state dashboard, then be guided to personalize. *(Opus for the gateway decoupling + empty-state architecture; Sonnet for the setup UI.)*

> **Verify each box:** each behavioural change gets a co-located test (the Tests bullet is the floor, not the ceiling), green before commit. **Phase acceptance:** point `PORTYX_CONFIG_DIR` at an empty dir and run a *prod* build end-to-end — every tile paints a designed empty state (no broken images/blank cards), first-run writes config over SSE, and you reach a working dashboard with no AI backend and no `media-control` present.

- [ ] Gateway off by default: the LLM gateway and every AI utility (assistant, meeting-notes) become **opt-in**, gated on config, degrading to a clear "connect an AI backend" state when absent — portyx must install and run fully without Claude Code or any token
- [ ] Move the AI backend config from build-time to **runtime**: today `apps/web/src/lib/llm.ts` reads `VITE_GATEWAY_URL`/`VITE_GATEWAY_TOKEN` inlined by Vite at build (`vite-env.d.ts`), so a shared build bakes in *my* token and a user would have to rebuild to connect their own AI. Move backend URL + token into `config.json`, served to the SPA and (per the existing post-MVP note) proxied through the daemon so the token never ships in the browser bundle — this is what makes AI genuinely opt-in without a rebuild
- [ ] Graceful empty states for every tile on a virgin config: no wallpapers dir → a shipped default gradient (never a broken image); empty shortcuts/services/todos → inviting "add your first…" affordances, not blank cards; audit each tile against a wiped `~/Library/Application Support/portyx`
- [ ] First-run setup flow: a lightweight onboarding (first-boot modal or settings-driven) for `displayName`, weather location, wallpapers dir, and optional AI backend — writing straight through `/api/config` + SSE
- [ ] Permission preflight: detect and clearly explain the macOS TCC grants the daemon needs (Reminders/Automation for to-dos) with a "how to grant" link — no silent failures; extend DEVOPS
- [ ] Missing native-tool detection: `media-control` (Now Playing) and `caddy` (gateway TLS) are `brew`-installed and may be absent on a fresh machine — detect at daemon boot and degrade the affected widget to a clear "install `media-control` to enable Now Playing" state instead of erroring; surface the check in first-run
- [x] Config export/import + automatic backup + restore on first run: a wipe lost every shortcut on 2026-10-12. Problem and requirements in [`CONFIG-BACKUP.md`](CONFIG-BACKUP.md)
- [ ] Config export/import + automatic backup + restore on first run: a wipe lost every shortcut on 2026-10-12. Problem and requirements in [`CONFIG-BACKUP.md`](CONFIG-BACKUP.md)
- [ ] Ship sensible seed defaults (a couple of example shortcuts/services) so the first paint feels designed — clearly marked as examples to replace. **No wallpaper image ships (Luke, 2026-10-31).** The default background is a gradient preset; the user can pick another gradient, a solid colour, or a folder of their own images (thumbnail picker) in settings
- [ ] New-tab setup beyond Safari: today the new-tab takeover is documented Safari-only (DEVOPS homepage). Decide the sharing scope — either explicitly scope portyx to Safari in the README, or document per-browser setup (Chrome/Arc need a new-tab extension or their own mechanism, unlike Safari's homepage field) so non-Safari users aren't stuck
- [ ] Tests: daemon boots and every route returns sane empty-state payloads against a throwaway `PORTYX_CONFIG_DIR`; AI utilities render their disconnected state with no token

## Phase 17 — Config-driven slot layout

Goal: replace the hardwired bento in `dashboard.tsx` (fixed rails, fixed `tile-*` slots, per-tile reveal constants) with a **data-driven slot system** — a small set of named slots and 2–3 curated presets, selected/edited in config. This is what lets someone add, remove, or rearrange widgets *without editing core* — the deliberate middle path between today's fixed layout and a full drag-drop grid (rejected: high cost, erodes the curated aesthetic). *(Opus — the layout engine and preserving the reveal cascade/responsiveness are the subtle bits.)*

> Guardrail: the curated look **is** the product. Each preset must look hand-tuned; the responsive breakpoints (`index.css` bento) and staggered reveal must survive the refactor. No free-form drag-drop here — only named slots + presets. Revisit drag-drop only if it's the top ask *after* real use.
>
> **Verify each box:** layout model + renderer changes covered by tests, green before commit. **Phase acceptance:** switch presets live in settings and confirm each paints hand-tuned with the reveal cascade and responsive/compact behaviour unchanged; then add and remove a widget id in the layout config and confirm the grid re-lays-out correctly with **no core edit**.

- [ ] Model layout as data: a `layout` shape in `@shared` — named slots (e.g. `left-top`, `left-bottom`, `centre-*`, `right`) → widget ids, plus a `preset` selector; persisted in config, validated at the edge (drop unknown slots/widget ids, never crash)
- [ ] Make `dashboard.tsx` a generic renderer: read the layout config, resolve each slot's widget from the registry (Phase 18), render into the existing bento grid — no widget hardcoded in core; derive the reveal cascade from slot order, not per-tile constants
- [ ] Ship 2–3 presets (current bento as default, plus e.g. a compact and a services-forward variant), selectable in settings, live over SSE
- [ ] Degrade gracefully: a disabled widget's slot collapses cleanly; an enabled widget with no slot lands in a sensible default; responsive/compact behaviour identical to today
- [ ] Tests: layout validation (bad slot/widget dropped), renderer places widgets per config, reveal order follows slots, an empty slot doesn't break the grid

## Phase 18 — The widget contract (AI-extensible vertical slice)

Goal: formalize the implicit "add a tile" pattern into a documented, minimal **widget contract** so an AI agent (or person) can add a widget reliably and safely, and so the design system is a *primitive* every widget inherits for free. A widget is a source-level vertical slice — **not** a runtime plugin (sandbox/marketplace rejected): shared types → optional daemon route/service → web tile → registry entry → default slot. The fewer and more obvious the registration points, the more legible to AI. *(Opus — registry design + design-primitive extraction; Sonnet for the template + generator.)*

> Deliberately not a plugin loader or sandbox: widgets are source you read before it runs on your machine — the honest trust model for code with native daemon access. The contract's job is to make the slice tiny, uniform, and self-documenting.
>
> **Verify each box:** every registration point (registry, daemon mount, SSE seam) gets a test, and the scaffolder's raw output must pass `bun run test`/`typecheck`/`lint` *unedited*. **Phase acceptance:** `bun run widget:new demo` produces a widget that mounts, reveals, renders live data over SSE, and inherits the design kit — **without touching any core file** (prove it with `git diff` showing only new/userland files).

- [ ] Widget registry (web): generalize the `lib/utilities.ts` pattern into a tile registry — each widget declares `{ id, component, defaultSlot, defaultSize, query, reveal, requires? }`, where `requires?` names its dependencies (AI backend / a native tool like `media-control` / a TCC grant) so the shell can auto-render the Phase-16 empty/disabled state when unmet; `dashboard.tsx` (Phase 17) renders purely from the registry, so adding a widget = one registry entry + its files, never editing core render logic
- [ ] Daemon registration seam: a single obvious mount point for a widget's optional route/service (one list in `app.ts`/`index.ts`), so a widget's daemon side is added in one place, not threaded through core
- [ ] Live-data seam: a widget with push data must register its SSE event once — the event type in `@shared` (`events.ts`), the `EventBus` publish from its service, and the `use-daemon-events.ts` handler. Make this a single documented step in the contract (today these are hand-wired per widget across three files) so an agent adds live data without hunting
- [ ] Design system as a primitive: promote tokens + `glass-card` + tile chrome (reveal, spacing, states) into a documented widget kit so a custom widget inherits the frosted-glass look, cascade, and dark/light behaviour for free — an AI-generated widget still looks native to portyx; document the kit in `DESIGN.md`
- [ ] Template slice: a checked-in `widgets/_template/` (empty shared type + optional daemon route + tile using the design kit + registry-entry snippet + co-located test), copy-and-fill
- [ ] Scaffolder: `bun run widget:new <name>` stamps the template and wires the registry/route entries — the deterministic path an AI or human follows, minimizing hand-edits to core
- [ ] Widget contract doc (`.claude/WIDGETS.md`): slice anatomy, registration points, design-kit rules, and the trust note (daemon widgets run with the user's privileges — review before installing) — the spec an agent reads before adding one
- [ ] Prove it end-to-end: add or rebuild one widget *through the contract* to confirm no core edits are needed; tests — registry drives render, a template-generated widget mounts, reveals, and passes its own test

## Phase 19 — The "customize with AI" experience

Goal: make "clone portyx, tell Claude Code what you want, get your own dashboard" a first-class, guided experience for **downstream forkers** — the whole pitch of the base. The existing `.claude/` protocol was written for *building* portyx; this tunes it (and adds a prompt pack) for *extending* a fork. *(Sonnet — mostly authoring; Opus to pressure-test that an agent can actually follow it.)*

> **Verify each box:** these are docs, so they're verified by *use*, not unit tests — but they are still verified. **Phase acceptance:** the dogfood run is the gate — a fresh Claude Code session on a clean fork adds a working widget (and switches a layout) following *only* these docs, unaided; if it stumbles, the docs get fixed until it succeeds. Record the passing transcript as the proof.

- [ ] Downstream `.claude/` protocol: adapt the working docs so an agent dropped into a fork understands the widget contract, the core/userland seam (never edit core to add a widget), the design kit, and the test-as-guardrail loop — make AI-legibility an explicit goal of the codebase
- [ ] Prompt pack / recipes: a short set of copy-paste prompts and worked examples ("add a crypto-price widget", "add a GitHub-notifications widget", "switch to a compact layout") — the port-scanning / cc-proxy examples become the canonical walkthroughs
- [ ] Tests as guardrails for forks: ensure `bun run test`/`typecheck`/`lint` give an agent a fast, clear pass/fail after a change, and document that loop as how you know a customization didn't break core
- [ ] Upgrade guide: concrete steps for a fork to pull core improvements without clobbering userland (the Phase-15 mechanism), including what to do when a registration point moves
- [ ] Dogfood: in a fresh Claude Code session on a clean fork, add a widget end-to-end following only these docs; fix whatever the agent stumbles on — the docs pass when the agent succeeds unaided

## Phase 20 — Distribution, licensing & showcase

Goal: package portyx so a stranger installs it in one step, license it for free give-away, and show it off — the street-cred payoff. *(Opus for the install/licensing calls; Sonnet for README/site content.)*

> **Verify each box:** code/install items get the standard green gate; the marketing/docs/legal items aren't unit-testable, so each carries an explicit acceptance check instead. **Phase acceptance:** on a clean macOS user account with no access to your notes, follow *only* the public README from the one-line install to a running dashboard; the secrets/history scrub passes; the license boundary is documented; and the hero/demo/OG assets render correctly on the GitHub repo page and in a shared-link preview.

- [ ] One-step install: a Homebrew tap (`brew install <you>/tap/portyx`) or a hosted `curl | bash` that installs the deps (Bun, caddy, media-control), runs the existing `ops/install.sh`, and starts the agents — reusing the Phase-15 parameterized identifiers so it isn't Luke-specific. Note: shipping **source** (not a signed `.app`) sidesteps Apple notarization/Gatekeeper entirely — a deliberate distribution choice, not an oversight; `claude-code-proxy` stays user-built via `ops/build-gateway.sh`, never a distributed binary
- [ ] Pre-public secrets & history audit: `.env.local` is already `.gitignore`d and untracked, but before going public scrub git history for any token that ever landed in a commit (`.env.local`, rendered plists, `LLM_GATEWAY_TOKEN`), confirm `.env.example` carries only placeholders, and rotate anything that was ever real. Make this a hard gate before the repo flips public
- [ ] License: choose and add one (MIT/Apache-2.0 for max adoption + street cred) and reconcile with `claude-code-proxy`'s CC BY-NC-SA — since the gateway is a *separate opt-in* service (Phase 16), portyx itself stays freely licensable; document the boundary so redistribution is clean
- [ ] **README is the marketing** — treat the GitHub README as the primary (likely only needed) marketing surface and write it as a landing page, not docs. Structure, above the fold first: a hero **demo GIF/video** + one-line value prop → the "make it yours with AI" pitch (the differentiator) → a features-with-visuals section → **one-command install** → the customize-with-AI hook (a single killer walkthrough) → showcase/social proof → honest requirements & limitations → license + sponsor CTA. Reframe from "my Mac's dashboard" to "a base you make yours with AI"; replace the `Private. All rights reserved.` footer. Keep the deep/internal docs (DECISIONS, ARCHITECTURE, etc.) linked but *below* the pitch — the top of the README sells, the rest informs
- [ ] Produce the marketing visuals (README lives or dies on these): a polished hero **screenshot**, a short **demo GIF/screen-recording** of the dashboard + an AI customization happening, and a repo **social-preview / OG image** (shown when the link is shared). These assets are reused by any landing page — make them once, well
- [ ] (Optional) Small landing page: only if you want a shareable URL beyond GitHub — a single static page reusing the README's hero, demo, and install snippet. Keep it lean; the README does the real work, so don't let a site become a maintenance burden
- [ ] Showcase, not marketplace: a simple gallery (a section in the README, a page on your site, or `showcase/` in the repo) of screenshots linking to people's forks/configs — the ricing/show-off loop, zero backend; add a "submit yours" path (PR or form). Double duty as social proof in the README
- [ ] Contribution path: a short `CONTRIBUTING.md` covering how to submit a widget or fix (the contract from Phase 18, the test gate, the commit rules already in CLAUDE.md) plus a code of conduct — so community contributions have a lane distinct from the fork-and-showcase loop
- [ ] Release hygiene: tag `v1.0`, a short CHANGELOG, and a "known limitations" note (macOS-only, needs Bun + brew tools, AI features need your own backend); verify the full install on a clean machine/user account

---

## Later / post-MVP

- Auto-rotate wallpapers on a schedule; per-time-of-day wallpaper.
- Service actions (start/stop/restart known dev servers) — needs a safe command registry.
- Keyboard-first command palette (⌘K) over shortcuts + services + search.
- Expose the gateway off-LAN through a tunnel or reverse proxy (+ Caddy TLS) — at which point move the AI bearer token server-side (proxy through the daemon) so it never ships in the browser bundle.
- Calendar / unread / system stats tiles.
- Multi-machine: point the daemon at remote hosts.
- **Monetization — revisit post-adoption, never at the expense of adoption.** The base stays free + open-source (that's what earns the street cred and the forks). Only *after* there's a real user base, and only if a natural premium layer emerges, consider: GitHub Sponsors / tip jar (optional, non-gating); or an **open-core** paid layer for something genuinely extra (a hosted cross-machine sync service, a curated pro widget pack, paid setup/customization) while core stays free. Don't design any of this now — you only learn what people would pay for by watching how they use the free thing first. A paywall on the core is the one thing that kills the whole flywheel.
