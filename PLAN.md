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

- [ ] **Daemon catalog + icon routes** (`apps/daemon/src/routes/icons.ts`, new) — feed the picker without bundling anything client-side:
  - `GET /api/icons/catalog` → `{ lucide: string[], si: { slug: string; title: string; hex: string }[] }` — Lucide names from `readdir`-ing `lucide-static/icons`, Simple Icons metadata from `data/simple-icons.json`. This is the only catalog data the browser ever loads, and only when the picker opens; serve it with a long-cache header and gzip it in-handler (or via Hono's `compress` middleware on `/api` — Part B's precompression only covers static `/assets`, not route responses): ~444 KB → tens of KB, fetched once then cached.
  - `GET /api/icons/si/<slug>` and `GET /api/icons/lucide/<name>` → the resolved SVG (via the resolver), `content-type: image/svg+xml`, `Cache-Control: public, max-age=31536000, immutable` (structured icons never change under a fixed slug/name). The picker lazy-loads these per rendered icon.
  - Wire into `app.ts` under `/api`. Tests via `app.request`: catalog shape, a known `si:`/`lucide:` svg 200s with immutable cache headers, an unknown one 404s.

- [ ] **Wire resolution into the monitor + warm on load** — `apps/daemon/src/services/shortcut-monitor.ts`: fold `iconSvg`/`iconColor` into `toView`, resolving via the icon-resolver, and **warm** it when config loads/changes (as favicons already warm) so the SSE connect-snapshot and `/api/shortcuts` already carry `iconSvg` — no post-paint flash in steady state. Resolution is synchronous-cheap, but keep warming off the request path so daemon boot / the first snapshot never blocks on it; an unresolved icon simply omits `iconSvg` and the tile shows its glyph until the resolved view arrives over SSE (the favicon UX). Extend the monitor test: a resolved `iconSvg` lands in the view; an unknown icon degrades to the glyph.

- [ ] **Dashboard renders SVG, drops the catalogs** — `apps/web/src/components/tiles/shortcuts-tile.tsx` `ShortcutIcon`: render from `shortcut.iconSvg` (+ `iconColor`) via the existing `dangerouslySetInnerHTML` path, and **delete the static imports of `LUCIDE_ICONS` (`lib/lucide-icons.ts`) and `useSIIcon` (`lib/si-icons.ts`) from this file** — the hot path must reference neither catalog. Precedence: `iconSvg` → `iconUrl`/favicon → letter glyph. Keep the Phase-10 `iconUrl`-change reset. Update the tile test to render from `iconSvg`.

- [ ] **Picker becomes a lazy, daemon-backed chunk** — make `IconPicker` a `React.lazy` import in `shortcuts-tile.tsx`, mounted behind `Suspense` only when the add/edit form opens. Inside, fetch `/api/icons/catalog` once for the searchable list; render a **search-filtered** grid (only matched icons render — bounding it to a handful in the common case) and load each rendered icon's SVG from `/api/icons/{si,lucide}/<id>` (browser-cached immutable, so each is fetched at most once ever across all opens). If a filter can still render a very long list, window the grid (render only on-screen rows) so the request/DOM count stays bounded. Keep the current UX (search, click-to-select) and still emit `IconPickerValue` `{ icon: "lucide:Name" | "si:slug", iconUrl }`; SVG resolution stays the daemon's job. `lucide-react` remains **only** for the statically-imported chrome icons (`Search`, `X`, `Pin`, …), which tree-shake fine.

- [ ] **Delete the eager catalog modules** — remove `lib/lucide-icons.ts` and `lib/si-icons.ts` (nothing imports them once the picker is daemon-backed), so `import * as LucideIcons` / `import("simple-icons")` can never re-enter the bundle. Drop `simple-icons` from `apps/web` `package.json`. Post-build check: `dist/assets/*.js` contains neither catalog anywhere, and no chunk imports `simple-icons`.

- [ ] **Verify the bundle win** — after Part A, re-measure `dist/`: the `simple-icons` chunk (5.5 MB raw / 1.86 MB brotli) is **gone entirely**, and the main entry chunk drops substantially (full Lucide catalog gone). The picker requests only `/api/icons/*` from the daemon, never a bundled catalog. Record before/after sizes in the commit message / `ARCHITECTURE.md`.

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

## Later / post-MVP

- Auto-rotate wallpapers on a schedule; per-time-of-day wallpaper.
- Service actions (start/stop/restart known dev servers) — needs a safe command registry.
- Keyboard-first command palette (⌘K) over shortcuts + services + search.
- Expose the gateway off-LAN via the existing Cloudflare Tunnel (+ Caddy TLS) — at which point move the AI bearer token server-side (proxy through the daemon) so it never ships in the browser bundle.
- Calendar / unread / system stats tiles.
- Multi-machine: point the daemon at remote hosts.
