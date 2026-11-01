# DECISIONS.md — Architectural & Product Decisions

Living record of the key decisions and *why*. Read before changing anything these touch. Append new ones as they're made.

**Entry format:** short heading, then the decision, the reasoning, and what was rejected.

---

## Host: native macOS launchd, not the Pi/Docker

The always-on daemon (and the LLM gateway) run on **this Mac as `launchd` agents**. No Docker, no Raspberry Pi.

**Why:** the headline features — scanning localhost listening ports, reading/controlling Now Playing, launching native apps — are all about *this machine*. A container on the Pi physically can't reach them. This is a deliberate break from the usual self-hosting default.

**Rejected:** Docker on the Pi (kills every device-local feature); `nohup`/tmux (not durable across reboots/logout).

## The browser is just a face; a local daemon provides the capabilities

The dashboard is a browser new-tab page, but a small **always-on local daemon** does everything the browser sandbox can't.

**Why:** web pages cannot enumerate ports, read native media, or launch apps. The "always-on local server I need anyway" *is* the enabler — one stone, two birds. The daemon is the sole native/trust boundary and binds to localhost only.

**Rejected:** a pure web app (can't do the core features); a Tauri/Electron native shell (then it's no longer a *new tab*, which is the whole point).

## New-tab delivery: Safari "Homepage" URL, no extension

New tabs open via Safari Settings → "New tabs open with: Homepage" pointed at `http://localhost:5050`.

**Why:** target browser is Safari, which heavily restricts new-tab-override extensions. The homepage approach is zero-maintenance and needs no extension review. The daemon serves the SPA at a stable local URL.

**Rejected:** a new-tab-override browser extension (Safari blocks it); just bookmarking (not actually a new-tab takeover).

## UI: Tailwind + shadcn/ui

Adopt **Tailwind + shadcn/ui** for the frontend (the boilerplate leaves Tailwind as a per-project call).

**Why:** the design is heavy custom bento layout + glassmorphism. Tailwind makes that fast; shadcn gives unstyled, owned (copied-in), accessible Radix primitives we restyle — slick without a generic component-kit look, and no runtime UI dependency to track.

**Rejected:** hand-rolled CSS (slower); a fully-styled component kit (fights the custom look, reads as AI-made).

## Persistence: flat JSON file, not Postgres

User config (pinned services, shortcuts, settings) is a single JSON document under `~/Library/Application Support/portyx/`.

**Why:** it's kilobytes of low-concurrency data. A file is the leanest durable option, trivially inspectable/editable, zero infra. Keeps the always-on footprint tiny.

**Rejected:** PostgreSQL + Docker (absurd for this scale, and we're not on the Pi). `bun:sqlite` is the noted upgrade path if data ever turns relational/concurrent.

**Write semantics (Phase 1, write-serialization in Phase 10):** writes are atomic (temp file + `rename`, unique temp name per write) so a crash can't truncate `config.json`. Every mutator (`patchSettings`, the service/shortcut CRUD) is read-modify-write, and these are now **serialized through a per-store promise-chain mutex** (`services/mutex.ts`): the original "last-write-wins is fine" reasoning held for one settings field, but distinct concurrent mutations (e.g. *add a shortcut* + *patch settings*, each touching a different part of the document) would otherwise lose one whole change, which the SSE re-broadcast can't recover. The mutex makes each mutation see the previous one's result. `ShortcutIcons` uses the same mutex for index commits, plus a cached load-promise so concurrent first-time loads share one read (a late `readFile` can't reset the in-memory index to empty and clobber an already-persisted entry). Persisted `services[]`/`shortcuts[]` are shape-validated on read — malformed entries are dropped (Phase 10) so a hand-edited/stale-schema file can't feed `undefined` fields to a monitor.

## LLM gateway: standalone Rust `claude-code-proxy` behind Caddy

A separate always-on **`claude-code-proxy`** (Rust) exposes an OpenAI-compatible endpoint over the Claude Code CLI; **Caddy** fronts it for TLS/network exposure. The proxy binds to localhost.

**Why:** as an always-on service, footprint and robustness matter — a single static binary (~1K LOC, Tokio), no runtime to maintain. It ships **real bearer-token auth** (Node/Express equivalents don't — a hard requirement once other devices can reach it), **per-request model selection** (opus/sonnet/haiku), and **SSE streaming**. Running it as a shared gateway (not embedded in the dashboard) means every local service reuses one drop-in OpenAI endpoint backed by the existing Claude Code subscription rather than a metered API key.

**Rejected:** Node/Express proxies (no bearer auth, heavier); embedding the proxy in the daemon (couples a shared capability to one app); a metered API key (defeats reusing the subscription).

**Constraint:** `claude-code-proxy` is **CC BY-NC-SA 4.0 (non-commercial)** — fine for personal/internal use, must be revisited if it ever serves commercial workloads. The dashboard only talks to it over HTTP and does not inherit the licence.

## Two separate services, not one

The **daemon (Bun/Hono)** and the **LLM gateway (Rust)** are distinct always-on processes.

**Why:** they have different jobs and lifecycles — the daemon is device glue (native I/O, config, weather), the gateway is a shared OpenAI endpoint. Keeping them separate means the gateway is reusable by other services and swappable without touching the dashboard. ("Should the web part be Bun instead of the Rust proxy?" was a category confusion — the proxy isn't the web backend; the daemon is.)

**Rejected:** folding the proxy into the Bun daemon (loses the single-binary robustness and the shared-gateway model).

## Frontend rendering: SPA, no SSR

React SPA on Vite.

**Why:** a local page behind nothing, zero SEO value. SSR would add hydration/server-component complexity for no benefit.

**Rejected:** Next.js.

## Monorepo task running: `bun --filter`, per-package scripts

Root scripts fan out with `bun run --filter '*' <script>` (e.g. `dev`, `test`, `typecheck`); each workspace owns its own `dev`/`build`/`test`/`typecheck`. No `concurrently` or other runner dependency.

**Why:** Bun's native workspace filtering gives parallel, prefixed output for free. Critically, tests and the daemon's dev server **must run in their own package dir** — Bun only resolves the TS path aliases (`@web/*`, `@daemon/*`, `@shared`) when invoked there with that package's `tsconfig.json`, which also requires `baseUrl` + `ignoreDeprecations: "6.0"` set per-workspace (TS 6 deprecates `baseUrl`). A single root `bun test apps packages` fails to resolve those aliases. See `.claude/COMMANDS.md` gotchas.

**Rejected:** `concurrently` (extra dep for what `--filter` does natively); a single root-level `bun test` (breaks alias resolution).

## Weather: Open-Meteo

**Why:** genuinely free, **no API key**, current + daily forecast. Proxied through the daemon so there's no key or CORS handling in the browser.

**Rejected:** OpenWeatherMap / WeatherAPI (require keys, free-tier limits).

## Wallpaper art direction: muted near-black, not vivid gradient

**Why:** the refined mockup (`.claude/design-reference/mockup.png`, 2026-06-29) deliberately walks back the original "vivid liquid-gradient / the wallpaper is the colour" idea. The wallpaper now sits near-black and very low-saturation; the only real colour comes from the brand app-icons and the single cyan accent. This keeps the glass chrome legible and stops the background competing. Wallpaper stays user-selectable, but the default/target look is quiet. Full spec in `DESIGN.md` (§1, §2, §4) and the tile inventory in `DESIGN.md` §8.

**Rejected:** vivid/saturated gradient wallpapers as the default (too busy behind the glass; brand-icon colour reads better against dark).

The render also runs the source through a desaturating + darkening scrim (`backdrop-filter: saturate(0.6)` + dark gradient/vignette in `.wallpaper-scrim`), so *any* user wallpaper is crushed to the muted near-black nebula no matter how bright the source is.

## Wallpaper downscaling: macOS `sips`, no image library

The daemon downscales source wallpapers (several MB each) to a ≤2560px JPEG via `sips` (built-in macOS CLI), caching the result on disk content-addressed by source identity (`apps/daemon/src/services/wallpaper-store.ts`).

**Why:** raw multi-MB serving breaks the instant-paint goal. `sips` adds zero dependencies and is consistent with the daemon's shell-out philosophy (lsof/open/media-control). Cache writes are atomic (temp + rename), like ConfigStore. Cache dir is `~/Library/Caches/portyx/wallpapers`, overridable via `PORTYX_CACHE_DIR` (tests).

**Rejected:** `sharp`/`jimp` (native-binary or pure-JS image deps for a macOS-only tool); serving raw files (too large).

## LLM gateway calls go via same-origin proxy, not direct browser fetch

The assistant tile sends requests to a **relative `/v1/...` path**, not directly to `http://localhost:8787`. In dev, Vite's dev server proxies `/v1` → `127.0.0.1:8787`; in prod, a daemon route will do the same. `settings.gateway.baseUrl` defaults to `""` (empty = relative).

**Why:** `claude-code-proxy` returns `405 Method Not Allowed` to CORS preflight `OPTIONS` requests and sends no `Access-Control-Allow-*` headers. A cross-origin fetch from port 37293 to port 8787 hangs the browser indefinitely (the preflight response arrives but has no CORS headers, leaving the request suspended). Routing through the same origin eliminates the preflight entirely.

**Rejected:** setting `Access-Control-*` headers in the gateway binary (not our code); relying on users setting an absolute `baseUrl` (requires Caddy/Nginx config just to use the local app).

**Config note:** if a user sets a non-empty `gateway.baseUrl` in settings (e.g. a remote gateway behind Caddy with real CORS headers), it takes effect directly. The empty string is the local-only default.

## Ports: high/unusual numbers to avoid conflicts

Dev ports are **37291** (daemon), **37292** (daemon prod), **37293** (Vite), chosen to avoid conflicts with common tools (3000 = React/Rails, 5050 = pgAdmin, 5173 = Vite default, 8080 = proxy tools). The gateway stays on **8787** (Cloudflare Workers convention; shared with `claude-code-proxy`). These are hardcoded in `apps/daemon/src/index.ts` defaults and `apps/web/vite.config.ts`, and can be overridden via `DAEMON_PORT` / `DAEMON_PORT_PROD` env vars.

## Fonts: native macOS stack, not self-hosted woff2

Display = `ui-serif` (New York), UI = `-apple-system`, mono = `ui-monospace` (SF Mono) — tokens `--font-display`/`--font-sans`/`--font-mono` in `apps/web/src/index.css`.

**Why:** Portyx is a macOS-only Safari new-tab page where instant paint is the headline requirement. The system fonts give a premium, genuinely native look with zero download and no FOUT, and they aren't the AI-reflex faces (Inter/Playfair/Fraunces). This deliberately walks back DESIGN.md's earlier "self-hosted woff2" note (now updated, §3). If a custom display face is ever needed, self-host it as woff2 and swap `--font-display`.

**Rejected:** self-hosted woff2 (download cost + FOUT risk for no gain on one known platform); Google Fonts CDN (banned — speed/privacy).

## Localhost services monitor: probe semantics & presentation (Phase 4)

The status engine (`apps/daemon/src/services/service-monitor.ts`) builds the live snapshot from `lsof` discovery **unioned with** persisted pins, then derives each row's health with a **TCP connect probe** — not by trusting `lsof`. The probe **races IPv4 and IPv6 loopback** (`apps/daemon/src/services/port-probe.ts`): an IPv6-only dev server (`[::1]:port`) would otherwise read as offline because a `127.0.0.1` connect fails. `lsof` runs with `+c 0` (un-truncate command names) and the daemon decodes `\xNN` escapes, so the fallback name is "Adobe Desktop Service", not "Adobe\x20". HTTP title/favicon are fetched once per online port and cached until it drops.

**Why these choices:** a process can hold a listening socket while wedged, so an accepted connection is the real "up" signal. The snapshot shows **every** listening port (system services included), pinned-first then by port, scrolling within the tile — truthful over a curated allowlist (filtering is post-MVP). `ServiceStatus.icon` (favicon URL) is populated but **not rendered** in the rail: the mockup/DESIGN §8 use status dots for localhost; favicons are reserved for the shortcuts rail. The field stays in the contract for later use.

**Persistence/CRUD semantics:** only **pins** persist (`services[]`); runtime up/down is derived, never stored. Pins are unique by port. `ConfigStore.upsertService` sets a name only when supplied — re-pinning without one **keeps** the existing override; clearing is `renameService(port, null)`. Each `/api/services` mutation re-broadcasts config and triggers an immediate `monitor.refresh()`, which pushes a fresh `services` SSE event so all tabs converge.

**Rejected:** trusting `lsof` LISTEN state as health (misses wedged processes); IPv4-only probing (false-offline for IPv6 binds); a curated system-port denylist (fragile, maintenance trap).

## Shortcuts: favicon caching, resolution model & launch safety (Phase 5)

Shortcuts mirror the services shape — raw config (`shortcuts[]`) resolved into a runtime `ShortcutView[]` and pushed over SSE — but with three deliberate differences:

**Favicon bytes cached + served same-origin, not hotlinked.** `ShortcutIcons` (`apps/daemon/src/services/shortcut-icons.ts`) fetches each URL's page once, extracts title + favicon, downloads the favicon bytes to `~/Library/Caches/portyx/shortcuts` (index in `index.json`, keyed by sha1 of the URL), and serves them via `GET /api/shortcuts/icons/:hash`. **Why:** the browser *could* load a remote favicon directly, but caching bytes makes icons fast, reliable (no hotlink/CORS surprises), and avoids pinging every shortcut's host on each new-tab paint. Mirrors `WallpaperStore` (content-addressed, atomic temp+rename). A failed/empty/non-HTML fetch still records an index entry so a dead URL is fetched at most once; orphaned entries (after a target edit) are left in the cache (acceptable, not pruned).

**No polling loop (unlike `ServiceMonitor`).** Shortcuts only change on user edit, so `ShortcutMonitor` has `refresh()` (instant: config + already-cached metadata, safe on the mutation request path) and `warm()` (background: fetch missing metadata, then re-`refresh()`). Routes `await refresh()` then fire `void warm().catch(() => {})`; startup does the same. **Background warm failures are swallowed** so a network/disk hiccup never crashes the daemon (consistent with the service-monitor loop philosophy).

**Launch safety:** `shortcut-launch.ts` spawns `open`/`open -a` with an explicit argv (never a shell), so injection isn't possible; validation rejects non-http(s) URL schemes and app names starting with `-`. `validateShortcutCreate` **reuses `launchArgs`** as the single source of truth for "launchable".

**Known limitation:** `ShortcutView.name`/`iconUrl` are the *resolved* values (override → fetched → derived) and don't expose whether they came from a user override. The edit form therefore prefills the resolved name, so editing a URL with a long fetched `<title>` and saving freezes that title as an override. Fixing properly means surfacing the raw override on the view — deferred as not-MVP.

**URL shortcuts render as `<a href>`, not `<button>`.** `ShortcutItem` (shortcuts rail) and the pinned tile both render `<a href={target}>` when `kind === "url"` and not in edit mode; app and utility shortcuts remain `<button>`. **Why:** buttons suppress native browser link affordances — right-click → "Open in New Tab", cmd+click, status-bar URL preview — which felt wrong for URL shortcuts. In edit mode the element type switches back to `<button>` so the click opens the edit form instead of navigating.

**Rejected:** hotlinking remote favicons (privacy/reliability); a polling loop for shortcuts (nothing to poll); validating launch targets separately from the launcher (drift risk).

## WeatherService: push-on-every-fetch, not signature-debounced (Phase 7)

`WeatherService` (`apps/daemon/src/services/weather-service.ts`) publishes a `weather` SSE event on **every successful fetch** — unlike `NowPlayingMonitor`, which debounces by a content signature. **Why:** weather data changes on a 15-minute interval driven by Open-Meteo; pushing every fetch costs at most one event per interval, not one per poll, so there's no busy-channel risk. A signature check would add complexity for no real gain here. The in-memory snapshot is the cache; stale data for the old location is cleared when the location changes (even if the subsequent fetch fails), so users never see weather for the wrong city.

**`geocodeLocation()` utility is exported from `@daemon/services`** (calls the Open-Meteo Geocoding API — same provider, no key — to resolve a place name to a `GeoLocation`). The Phase 8 settings form uses raw lat/lon coordinate inputs instead (simpler; no extra round-trip). The utility remains available if a future phase adds place-name search to the location form.

**`eventRoutes` now requires a `WeatherService` argument.** The on-connect SSE snapshot includes the current `weather` state; the function signature is `eventRoutes(store, bus, monitor, shortcuts, nowPlaying, weather)`. Update callers when adding new SSE channels.

**Rejected:** signature-based debounce (adds complexity for a 15-min interval); embedding weather in the config broadcast (wrong conceptual layer — weather is live data, not user config).

## Settings & controls strip: Phase 8

The dashboard has a top-centre glass pill (`ControlsStrip`) with a theme toggle and a settings gear icon. The **settings dialog** (`SettingsDialog`) opens as a glass overlay; it is conditionally rendered (`{open && <SettingsDialog .../>}`) so it remounts on every open — `useState` initialises directly from the current config on each open without needing `useEffect`.

**Theme sync architecture — dual write, SSE convergence.** Theme lives in two places: `localStorage` (read instantly on load for a no-flash first paint, and as offline fallback) *and* the daemon config (`settings.theme`). `ControlsStrip` calls both `useUiStore.toggleTheme()` (updates localStorage + React state immediately) and `patchConfig({ theme })` (persists to the daemon + broadcasts over SSE). `useDaemonEvents` now calls `useUiStore.setTheme(config.settings.theme)` whenever a `config` SSE event arrives, so every open tab converges to the daemon's stored theme. **Why:** the dual-write gives instant UX (no waiting for the daemon) while still propagating the choice across tabs/sessions.

**Settings dialog pattern:** each section (Wallpaper, Location, Intervals, Gateway) calls `mutation.mutate` directly (no wrapper) with a `SettingsPatch`; on success the mutation's `onSuccess` updates the TanStack Query cache immediately, then the SSE echo updates it again (idempotent). Wallpaper selection is immediate (no Save button); the three form sections each have an explicit Save button. Validation rejects non-finite numbers and intervals < 250 ms before calling the mutation. The Location section also has a separate `detectMutation` (local to `LocationSection`) for the "Auto-detect from IP" button — it needs to imperatively update the form's controlled inputs on success, which the shared `onPatch` prop cannot do.

## Now Playing: event-driven `media-control stream`, not polling

`NowPlayingMonitor` (`apps/daemon/src/services/nowplaying-monitor.ts`) subscribes to **`media-control stream`** — a long-lived process that emits a line of JSON only when the track, play state, or position actually changes — and pushes a `nowplaying` SSE event when a significant field differs from the last. There is **no poll loop**: steady playback emits nothing, so the daemon idles near zero while staying instantly in sync. **Why the rewrite (the previous design polled `media-control get` every 5 s):** polling was slow (~1 s spawn latency per read), laggy (up to 5 s out of date — "now playing doesn't update"), and the timeline was almost always wrong (see below). Streaming is both lighter (one process vs. a spawn every few seconds) and immediate. The stream is **idle-gated** like the other engines (`start()`/`stop()` on SSE subscriber activity) and **self-heals**: `defaultProbes.stream` respawns `media-control` after a short backoff if it exits while subscribed.

**The stream runs on a pty, not a pipe — without it sync silently breaks.** `media-control`'s stdio is *block*-buffered when its stdout is an ordinary pipe (it only line-buffers to a TTY), so a JSON event line sits unflushed in the pipe until ~4–8 KB accumulate. With infrequent changes that takes *minutes*, during which the daemon reads nothing: it's perpetually a change or more behind — "shows the wrong track", "I paused it elsewhere and it still says playing", "it's not checking anything" (the symptom that the events exist but never arrive, then flush in a batch when the next change finally tips the buffer over). The fix: `defaultProbes.stream` allocates a pseudo-terminal via libutil's `openpty(3)` (`bun:ffi`), runs `media-control stream` with the pty **slave** as its stdout (so it sees a TTY and line-buffers, flushing each event immediately), and reads the **master** fd. We use `node:child_process.spawn` here (not `Bun.spawn`) because it reliably accepts a raw fd for `stdio`. macOS ships no `stdbuf`, and `script -q /dev/null` needs a controlling terminal the launchd/headless daemon doesn't have (`tcgetattr: Operation not supported`), so opening the pty directly is the only option that works unattended. The pty's `\n`→`\r\n` translation is absorbed by `applyStreamLine`'s `trim()`. Verified end-to-end: an external pause/play now lands over SSE in ~350–400 ms (a track change in ~1 s, bounded by macOS metadata load), versus never.

**The position carries its measurement time (`elapsedAt`) — the timeline-accuracy fix.** `media-control` reports `elapsedTime` as the position *at* a `timestamp`, which can be seconds-to-minutes stale (e.g. a paused track frozen at its pause position). The old code read `elapsedTime` as if it were "now", so the bar was usually wrong. We now parse `timestamp` into `elapsedAt` (epoch ms) and carry it through the contract; the client computes the live position as `elapsed + (Date.now() - elapsedAt)/1000` while playing — correct regardless of SSE/render delay. **Because position is now a discrete event** (a seek, or the fresh `elapsedTime` that accompanies play/pause) rather than a value sampled on a clock, the anchor (`elapsed` + `elapsedAt`) **is** part of the change signature — the opposite of the old poll model, which excluded the always-advancing elapsed to avoid per-tick pushes. The client still interpolates the bar forward from the anchor between events.

**Coalescing window (`COALESCE_MS`, 150 ms).** `media-control` reports a play/pause as two events ~ms apart (the `playing` flip, then a fresh `elapsedTime`/`timestamp`). The monitor coalesces a burst into one publish carrying the final position, so the client never briefly extrapolates from the stale pre-toggle anchor. Idle cost is zero (the timer only arms during a change). Tests inject `coalesceMs: 0`.

**Transport control is fire-and-forget.** `monitor.control(cmd)` passes the verb to `media-control` and **returns immediately**; the live stream reports the resulting state (a play/pause within ms, a next/previous track-change once macOS loads it). This replaces the old engine's post-command re-poll, which blocked the HTTP response for **up to ~6 s** (`refresh()` + 4×600 ms retries, each a ~1 s `media-control get`) and made pressing a button feel like it was wrestling the system. The play/pause button stays optimistic for instant feedback.

**One-shot seed at `start()`.** `start()` does a single `read()` (`media-control get`) to seed `state` before the first stream event, so a GET / SSE-connect snapshot has data immediately. `start()` is idempotent; `stop()` ends the stream and clears the coalescing timer.

**Artwork served from a route, not embedded in SSE.** Artwork bytes are fetched once per track (a separate `media-control get` *with* artwork; the stream runs `--no-artwork`), held in memory on the monitor, and served from `GET /api/nowplaying/artwork` cache-busted by a content hash (`?v=<Bun.hash>`); the SSE payload carries only that URL. **Why:** base64 artwork in every push would bloat the channel; a same-origin route mirrors the shortcuts-favicon approach and lets the browser cache hard.

**Backend: `media-control`, not `nowplaying-cli` (macOS 15.4+).** Now Playing uses `media-control` (entitled MediaRemote access), *not* `nowplaying-cli`. macOS 15.4 added entitlement verification to the private MediaRemote framework, so unentitled CLIs get nothing back — that's why browser media (e.g. YouTube Music) stopped appearing. `media-control` reaches MediaRemote through an entitled system binary and keeps working on 15.4+. Its `stream`/`get` output is line-delimited JSON (`{ type, diff, payload }` for stream; a single object for get), parsed/merged defensively and purely in `nowplaying.ts` (`applyStreamLine` + `extractRaw`), so the logic is testable without the binary.

**Known limitation: app handoffs aren't reflected live (needs a refresh).** When the *now-playing application* changes (e.g. a browser tab → the Music app), `media-control stream` does **not** emit a fresh `diff:false` snapshot for the new app — it sends bare `diff:true` partials (often just `{playing:…}`, no title/bundleId) that the daemon merges onto the **previous** app's accumulated state, yielding a stale/hybrid track. A full snapshot only arrives later, on the next *track* change within whatever app is then active. A page refresh fixes it because `start()` re-seeds from a fresh `media-control get` (authoritative full state) with an empty accumulator. The only robust live fix is a periodic reconciliation `read()` (`get`) folded through `ingest()` — `ingest` only publishes on a signature change, so steady playback would stay SSE-silent — but that reintroduces a poll loop, trading away the zero-poll/near-zero-idle property above. Deliberately **not** done; revisit only if live handoff matters more than idle cost.

**Empty-state / missing-binary handling.** The wrapper treats a missing `media-control` binary, a spawn failure, or empty/`{}`/no-title output as "nothing playing" (null track) — never an error. The tile shows "Nothing playing". Install with `brew install media-control` to enable live data.

**Client interpolation (`useInterpolatedElapsed`).** Anchors on `elapsedAt` when present (else receipt time); re-baselines on a new push (fresh `elapsed`/`elapsedAt` or a track change), and freezes/resumes at the live interpolated position on a bare optimistic play-state toggle so the bar neither jumps nor rewinds before the real push lands.

**Signature reset on `start()`:** `start()` resets `this.signature = ""`. Without this, a tab reconnecting while the same track plays would match the signature on the first event and emit nothing, leaving the client on the stale `elapsed` from the on-connect snapshot. The reset guarantees a publish.

**`intervals.nowPlaying` is now vestigial.** The config field (and its settings input) is retained for compatibility/validation, but the stream is event-driven and no longer reads it. Left in place to avoid churning the settings schema + tests; can be removed in a later settings pass.

**Rejected:** polling `media-control get` (slow, laggy, wrong timeline — the thing we replaced); computing the live position on the daemon and pushing it (still wrong for the stale pre-toggle event without coalescing; anchoring on `elapsedAt` is delay-immune); base64 artwork over SSE (payload bloat); a non-optimistic play button (slow if the player lags reporting state).

## Weather location: daemon-side IP geolocation, not browser Geolocation API

Location auto-detection calls `ip-api.com/json` from the daemon (`apps/daemon/src/services/geo-detect.ts`, `detectLocationByIp()`), not the browser's `navigator.geolocation`. **Why daemon-side:** the daemon is always-on and has internet access; calling from the browser would require a user permission prompt on every browser that opens the tab, and would only work while a tab is open. The daemon call is silent, requires no user interaction, and works correctly even when no tab is open.

**Startup sentinel:** at daemon boot (`index.ts`), if the stored location matches the exact London install defaults (`lat: 51.5074, lon: -0.1278`), auto-detect fires once and patches the config. This is a heuristic (exact coord comparison, no explicit "user has set this" flag) — acceptable for a personal tool. Once any value is changed (even to nearby coords), the sentinel never fires again. The `store` singleton is exported from `app.ts` to allow `index.ts` to read and patch config before the HTTP server starts accepting requests.

**On-demand route:** `POST /api/config/detect-location` detects and patches in one call (503 if ip-api.com is unreachable). The settings dialog's Location section has an "Auto-detect from IP" button that calls this endpoint, updates the TanStack Query cache, and repopulates the form fields — matching the existing mutation pattern but with a separate `detectMutation` local to `LocationSection` (it also needs to imperatively update the form's controlled inputs, which the parent `onPatch` callback cannot do).

**Rejected:** browser `navigator.geolocation` (permission prompt, tab-only); adding a `locationAutoDetected: boolean` settings flag to avoid the coord sentinel (schema churn for a one-time boot check); triggering a weather re-fetch after startup detection (the next 15-min cycle naturally picks up the new location; the WeatherService already clears stale data when location changes).

## Utility shortcuts: client-side launch, frontend-only registry (Phase 11)

A third shortcut kind — `utility` — stores the `utilityId` (e.g. `"assistant"`) as its `target`. The daemon stores and CRUDs utility shortcuts identically to URL/app shortcuts; it skips the URL/app target validation for utilities and returns 400 for any `/launch` call (safety net — the frontend never calls launch for utilities). The daemon has no knowledge of what utilities exist.

The built-in utilities registry lives entirely in the frontend (`apps/web/src/lib/utilities.ts`): a static list of `{ id, name, icon, description }` objects. Adding a new utility = add to the registry and wire up a modal component. The `target` field (= utilityId) maps to the registry at click time.

Modal state lives in the Zustand UI store (`openModal: string | null`) — same pattern as `settingsOpen` in `App.tsx` but generalised. `ShortcutsTile` dispatches `openModalById(shortcut.target)` on click for utilities; `App.tsx` renders the corresponding modal.

**Why client-side registry:** the daemon doesn't need to understand utility semantics — it's a generic launcher. Keeping the registry in the frontend means new utilities never require daemon or schema changes, just a frontend file.

**Rejected:** a server-side utility endpoint (unnecessary coupling); a dedicated `utilityId` field (the existing `target` field already carries the identifier, keeping the schema minimal).

## Shortcut icon override: structured prefix string, not a union type

The `Shortcut.icon` field (`packages/shared/src/config.ts`) uses a plain string with a prefix convention: `"si:<slug>"` for Simple Icons, `"lucide:<Name>"` for Lucide icons. The field takes precedence over `iconUrl` (the daemon-fetched favicon). `null` clears the override; absent means fall through to `iconUrl` or the letter-glyph.

**Why:** a union/discriminated type would be cleaner but would require a schema migration and daemon parsing logic for what is ultimately a display-only field. The prefix string is trivially validated (`str.startsWith("si:")`) and passes unchanged through JSON — the daemon stores it opaquely, the frontend interprets it. If a third icon source is ever added, a new prefix is enough.

**Simple Icons are lazy-loaded.** The full `simple-icons` package is a dynamic `import('simple-icons')` Vite chunk, loaded once on first picker open and cached at module level in `apps/web/src/lib/si-icons.ts`. Lucide icons use `import * as LucideIcons from 'lucide-react'` — all ~3,979 unique icons (excluding `*Icon` alias duplicates) are available in the picker. Tree-shaking is sacrificed in favour of full coverage; the tradeoff is acceptable because the picker is only rendered while editing shortcuts on a personal localhost tool.

**Rejected:** a separate `iconType` discriminator field (adds schema width for a frontend-only concern); embedding SVG bytes in the JSON (bloat; SI slugs are the stable identity).

## Accent colour: monochrome default, user-overridable from 6 presets

The default accent is **monochrome** — near-white (`oklch(0.96 0.004 265)`) in dark mode, near-black (`oklch(0.22 0.02 265)`) in light mode — replacing the original confident cyan-green. The user can pick from 6 named preset pairs in Settings → Accent Colour; each pair stores an `accent` + `accent-foreground` OKLCH string, persisted in Zustand (`accentColor`) + localStorage (`portyx.accentColor`) and applied at runtime by `useApplyTheme` as `--accent` / `--accent-foreground` on `documentElement`. Selecting "Default" removes the override and falls back to the CSS `:root` values.

**Why monochrome default:** the cyan-green competed with the wallpaper's ambient colour and with brand app-icons. Monochrome glass chrome lets any wallpaper breathe and keeps the focus on the content, not the chrome. Presets are opt-in personality — the sane baseline is calm.

**Rejected:** always-configurable free OKLCH picker (too much rope; foreground contrast is tricky to guarantee); hardcoding any single hued accent as the default (it inevitably fights some wallpapers).

## Settings: Location section as auto/manual toggle

The weather location section defaults to a manual lat/lon/label form. An "Auto-detect from IP" toggle (when ON) calls `POST /api/config/detect-location`, shows the detected city name, and hides the form; switching it OFF restores the manual form. On auto-detect error, the toggle reverts to OFF so the user still has the manual form. A separate `detectMutation` (local to `LocationSection`) is used alongside the shared `onPatch` because auto-detect imperatively updates the form's controlled inputs — which the shared callback cannot do.

**Why:** an always-visible form with a separate auto-detect button felt cluttered; the toggle makes the intent explicit ("I want automatic" vs. "I want to set a custom location") and hides the irrelevant form fields.

## Pinned shortcuts are hidden from the shortcuts rail

When a shortcut is marked `pinned: true`, it is **excluded from the right-rail grid** (grouped by category) and shown only in the Pinned tile (centre column). This is the default behaviour, not an option.

**Why:** a pinned shortcut already has the most prominent slot. Showing it in both places is noise and doubles the visual weight of that entry. The category grouping in the rail is for *browsing* shortcuts; pinned is for *instant launch* — these are mutually exclusive roles.

**Rejected:** showing pinned items in both places (redundant, clutters category groups).

## SSE connection is visibility-gated on the client (perf audit)

`useDaemonEvents` (`apps/web/src/hooks/use-daemon-events.ts`) holds the `/api/events` EventSource **only while the tab is visible**: it closes the stream on `document.hidden` and reconnects on show (via a `visibilitychange` listener). **Why:** the daemon already stops every monitor when its SSE subscriber count hits zero (idle gating, see ARCHITECTURE.md), but a *backgrounded* new-tab page used to keep its stream open and pin the `lsof`/`media-control` loops on for a tab nobody was looking at. Closing the stream when hidden is the lever that lets the existing gating actually fire — it's the single biggest idle-CPU win and the reason the daemon needed no changes. The same handler sets a `data-tab-hidden` root attribute — a cheap, general "tab hidden" marker (it used to pause the wallpaper drift, now removed for performance; the clock sweep pauses via its own visibility listener, so nothing reads it today). On reconnect, TanStack Query's `staleTime: Infinity` keeps the last values so the tab repaints from cache instantly while the daemon's on-connect snapshot refreshes it (no blank flash).

**Deliberate non-bugs:** `connected` stays `true` while hidden (invisible anyway, and avoids an offline-flash on return); instant disconnect (no grace period) means rapid tab-flipping re-spawns the monitors each show — acceptable until it proves annoying.

**Rejected:** a grace-period before disconnecting (premature; revisit if churn bites); keeping the stream open while hidden (defeats the daemon's idle gating); the audit's suggested wallpaper fix that toggled `animation-play-state` on `document.documentElement` (wrong element — the animation lives on `.wallpaper-img`); pre-computing the per-tile `--stagger` style objects (`dashboard.tsx`) — tiles aren't memoised, so the allocation has zero measurable cost.

**Audit verdict (for future passes):** the daemon (`apps/daemon`) is already optimal for 24/7 idle — gated loops, debounced publishes, disk-cached favicons/artwork/wallpapers, clean timer/listener teardown, IPv4-first probing. Don't "optimise" it without a measured reason.

## Always-on tab: no perpetual animation (idle GPU)

The dashboard is a new-tab page open all day, so the binding constraint isn't the daemon (near-0% idle) but the **browser tab's GPU compositing** — anything that animates *continuously* recomposites forever, and a busy WindowServer is what a measured perf pass surfaced (alongside unrelated corporate MDM/EDR agents that dominate the machine). Two perpetual effects were removed/throttled:

- **Wallpaper is static**, not drifting. A 64s `wallpaper-drift` loop sat *behind* ~8 glass cards that each apply `backdrop-filter: blur(22px)`; backdrop-blur over a **moving** backdrop can't be cached, so every frame re-sampled and re-blurred the wallpaper ×8 — continuous heavy GPU. Static wallpaper → each blur computes once and caches → ~zero idle GPU, with no perceptible visual loss (the drift was imperceptibly slow).
- **Clock sweep uses `requestAnimationFrame`** and auto-pauses when the tab is hidden. The per-frame JS cost is negligible (trig + one style assignment); GPU compositing cost is the same at any cadence because the hand is moved via `transform` only (compositor-only). A 10 fps `setInterval` was briefly used but the visible stepping was noticeable, and the performance saving over rAF was unmeasurable for this workload.

**Why not just `prefers-reduced-motion`?** That's user-/OS-gated and all-or-nothing; the point is the *default* must be light for an always-on surface. Reduced-motion still applies (kills the entrance + cross-fades) on top.

**Rejected:** dropping `backdrop-filter` for a flat fill (the frosted glass is core to the identity, and it's cheap once the backdrop is static); a settings toggle per effect (the lightweight default is the right answer, not a knob).

## To-do list: synced with Apple Reminders, cache-first (Phase 12)

A low-friction to-do list, two-way synced with the macOS **Reminders** app (and thus iPhone over iCloud). The daemon owns a flat-JSON `todos.json` cache that is the UI's source of truth; a background engine (`TodoSync`) mirrors every change into Reminders and polls it back. You don't sync with "Apple's cloud" directly — you drive the local Reminders app, and it does the iCloud → iPhone sync for free.

**Cache-first — never block on Reminders.** Reminders' scripting bridge is *cold-slow* (a first/odd call can take ~10s while the app wakes or iCloud settles, measured) and only *warm-fast* (~0.3s). So an add/toggle/delete writes the local store and pushes over SSE immediately (instant UI), and the Reminders write-through runs asynchronously. A gentle poll (60s, idle-gated) pulls **only incomplete** reminders back and reconciles — so completing a to-do (here or on another device) marks it done in Reminders and drops it from the active list. Portyx is the *active* list, not a completed archive: hiding done items is the desired UX, and pulling incomplete-only (`whose({completed:false})`, filtered server-side) keeps the query fast against an account with thousands of done reminders. Reminders is authoritative for a linked item's title, but an item with an in-flight local change (`pending`) is shielded so a poll can't clobber it before its write lands. A failed write-through flags the item (`error`, kept `pending`) and is retried on the next poll; an optimistic delete whose remote delete fails self-heals (the next poll re-adopts the still-present reminder — truthful, since it really does still exist).

**Bridge = `osascript`/JXA, injection-safe by construction.** The daemon reaches Reminders through `osascript -l JavaScript`, which passes its trailing command-line args to the script's `run(argv)`. The script text is a *fixed constant*; every untrusted value (a title, a reminder id) travels as an `argv` element and is never interpolated — closing the AppleScript/JXA injection vector (verified: `$(rm -rf /)`, `;`, and quotes pass through as inert data). JXA over AppleScript because it `JSON.stringify`s structured results cleanly.

**One serialized queue for all `osascript` work.** Write-throughs and the poll share a single mutex, so the slow, not-reentrant-friendly bridge is never hit concurrently and a poll can never interleave with an in-flight write and clobber it. Every shell-out is bounded by a timeout so a stuck `osascript` (Reminders mid-sync) can't wedge the queue.

**v1 syncs the account's default Reminders list.** A configurable list — and a `todos` refresh-interval setting — are deferred so the settings/validation surface stays untouched for this phase.

**TCC permission (the real operational gotcha).** The first time the daemon scripts Reminders, macOS shows a one-time Automation/Reminders consent prompt; the grant is per-executable (the daemon's `bun`). The daemon runs as a **LaunchAgent in the GUI session**, which *can* present that prompt — a system LaunchDaemon couldn't. See DEVOPS.md for the one-time grant.

**Rejected:** **EventKit via a Swift helper** — richer queries and `EKEventStoreChanged` callbacks (no polling), but it needs full Xcode to compile here (Command Line Tools alone fails to build the EventKit module) and ships a compiled binary; revisit if 60s polling proves too coarse. **Direct reads of `~/Library/Reminders`** — private, undocumented, Full-Disk-Access-gated, fragile. **Blocking the request on the write-through** — the bridge is far too slow (~10s cold). **Storing to-dos in `config.json`** — they churn and grow, and the other monitors re-read config; own file instead.

## Shortcut reorder: array position is the order (no position field)

`PUT /api/shortcuts/order` accepts a full ordered array of IDs; `ConfigStore.reorderShortcuts` rebuilds the `shortcuts` array in that order and writes it back. The array's own index IS the display order — there is no separate `position`/`rank` field. Any IDs missing from the payload are appended at the tail (preserving them rather than deleting).

**Why:** adding a `position` field requires a migration and complicates every write that needs to renumber. The flat-JSON store is already a full rewrite on every mutation, so rewriting in a new order is free. Append-tail semantics mean a partial reorder (e.g. dragging only pinned items) can't accidentally drop shortcuts that weren't mentioned.

**Where:** `apps/daemon/src/services/config-store.ts` (`reorderShortcuts`), `apps/daemon/src/routes/shortcuts.ts` (`.put("/order", ...)`), `apps/daemon/src/routes/shortcut-validation.ts` (`validateShortcutOrder`), `apps/web/src/lib/api.ts` (`reorderShortcuts`).

## Clock sweep: CSS-filter div + CSS-transform-only RAF, not canvas or SVG attribute mutation

The ambient clock sweep in the centre tile (`ClockSweep` in `clock-tile.tsx`) uses a `<div>` with `filter: blur(14px)` moved by `requestAnimationFrame` that writes only `el.style.transform` each frame.

**Why:** two alternatives were tried and failed. (1) CSS `filter: blur()` on an SVG element with `setAttribute` per frame leaves GPU compositing residue — "ghost" marks at old positions — because the filter's compositing layer doesn't reliably clear between frames when content changes via attribute mutation. (2) Canvas `ctx.filter = "blur()"` clips the blur result at the canvas bitmap boundary; since the hand tip sits at the card edge, the glow only spreads inward, giving half the effective blur radius. A CSS-filtered `<div>` avoids both: CSS `filter` spreads fully before being clipped by the parent's `overflow: hidden`, and `transform` changes are compositor-only so there is no repaint and no layer residue.

**Rejected:** `@property` + CSS `@keyframes` conic-gradient (angular sweep looks circular regardless of card aspect ratio); canvas with `clearRect` (proper cleanup but weak edge blur); SVG attribute mutation + CSS filter (artifacts).

## Shared edit mode: ShortcutsTile ↔ PinnedTile via Zustand

`shortcutsEditing: boolean` lives in `useUiStore` (`apps/web/src/store/ui.ts`), not as local state in `ShortcutsTile`. Both tiles read the same flag, so activating edit mode in the Shortcuts rail simultaneously puts the Pinned tile into its DnD/unpin mode.

**Why:** if the flag were local to `ShortcutsTile`, `PinnedTile` would need a prop-drilled callback or a sibling context. Zustand global state is the project's existing solution for cross-tile UI concerns (theme, connected, openModal) — this extends the same pattern. The flag resets to `false` when the user clicks the checkmark toggle.

**Rejected:** prop drilling through the parent layout (adds coupling to `dashboard.tsx` for a purely UI concern).

## DnD reorder: native HTML5 drag, no library

Drag-to-reorder in `ShortcutsTile` and `PinnedTile` uses `draggable`, `onDragStart`, `onDragOver` (with `preventDefault`), `onDrop`, `onDragLeave`, `onDragEnd` on the item wrapper `<div>`. A `useRef<string | null>` stores the dragged ID (not state, to avoid re-renders mid-drag); `dragOverId` state drives the drop-target highlight ring.

**Cross-category drop (ShortcutsTile only):** if `fromItem.category !== targetCategory`, calls `updateShortcut(fromId, { category: targetCategory })` instead of reorder — the item moves category and floats to the end of its new group.

**Cross-tile drag (PinnedTile → ShortcutsTile):** dragging a pinned item into the shortcuts rail unpins it and assigns it to the drop target's category. The mechanism is a `draggingPinnedId: string | null` field in `useUiStore` (`apps/web/src/store/ui.ts`). `PinnedTile` sets it on `onDragStart` and clears it on `onDragEnd`; `ShortcutsTile.handleDrop` uses it as a fallback when `dragId.current` is null (i.e. the drag originated elsewhere). If `fromItem.pinned`, the handler calls `updateShortcut(fromId, { pinned: false, category: targetCategory })` and then clears the store flag.

**Edit-click for pinned items:** clicking a pinned item in edit mode opens the full `ShortcutForm` modal directly inside `PinnedTile` (not delegated to ShortcutsTile). `PinnedTile` owns its own `form: string | null` local state and renders a `FormModal` + `ShortcutForm` fragment below its `GlassCard`. `ShortcutForm` and `ShortcutFormProps` are exported from `shortcuts-tile.tsx` for this reuse.

**Rejected:** `@dnd-kit` or similar library (dependency overhead for a two-tile feature; native API is sufficient given the simple flat-list layout); `dataTransfer.setData` for cross-tile drag (would require threading the event through the `ShortcutItem` → `ShortcutGroup` → `ShortcutsTile` callback chain; the store is cleaner given Zustand is already in play).

## Search bar doubles as a shortcut launcher (command palette)

The `SearchBar` component (`apps/web/src/components/search-bar.tsx`) filters shortcuts by name as the user types and shows a dropdown of up to 6 matches. Enter launches the highlighted row (or the sole match); if there are no matches or multiple unselected ones, the normal Google/URL resolution fires. The dropdown is portaled to `document.body` to escape the `GlassCard`'s `backdrop-filter` stacking context.

**Why:** the search bar auto-focuses on every new tab, so "type to find a shortcut" costs zero extra interaction vs. a separate command palette trigger. Extending the existing component keeps the UI surface minimal — no new tile, modal, or ⌘K shortcut required.

**Rejected:** a dedicated ⌘K command palette overlay (extra complexity, extra trigger; the search bar is already the natural landing zone for keyboard intent). Shortcut data is already in the TanStack Query cache from `["shortcuts"]`, so no extra fetch is needed.

## Distribution: a compiled binary from a Homebrew tap, user files in a rice folder (2026-11-01)

A Homebrew formula in the owner's tap (`LukeHawkins/homebrew-tap`) installs one signed arm64 binary, built with `bun build --compile`. The binary holds the daemon, the CLI and the built SPA. `brew services` runs it. No Bun is needed at runtime. Intel is out of scope. Taken by Luke on 2026-10-31 (SPIKE-2026-10-31 section 3); built on branch `brew`.

Three locations, three owners:

| Layer | Location | Owner | Update |
|---|---|---|---|
| Core: daemon, CLI, embedded SPA | Homebrew prefix (`opt_bin/portyx`) | portyx | `brew upgrade` replaces it |
| Rice: `theme.css`, later widgets and layout | `~/.config/portyx/` (`PORTYX_RICE_DIR`) | the user and the user's AI | core never writes it |
| Private data: config, to-dos, history | `~/Library/Application Support/portyx/` (`PORTYX_CONFIG_DIR`) | the user | backed up, never shared |

**Why:**
- A user who edits source in the Homebrew prefix loses the edits on every upgrade. User files outside core survive (LazyVim, oh-my-zsh, Übersicht, SketchyBar, Obsidian, Home Assistant).
- `/opt/homebrew/bin/bun` is ad-hoc signed. The Reminders grant is tied to its build hash, so every `brew upgrade bun` resets it. A binary signed with a stable identity can keep it (risk R3, to test).
- The binary starts in about 0.15 s and uses about 43 MB RAM. It is 62 MB (25 MB gzipped).
- The Claude Code gateway is opt-in and never shipped (its licence is CC BY-NC-SA).

**R1 result (2026-11-01): GO.** A user widget can be compiled inside the binary. Proof of concept: a compiled binary ran `Bun.build` at request time on a `tile.tsx` in a rice folder outside the binary, with no `node_modules` in any parent folder. A plugin maps `react`, `react/jsx-runtime`, `react/jsx-dev-runtime` and `portyx` to shims on `globalThis.__portyx`. Every other bare import is an error. Local imports (`./format.ts`) are bundled into one ES module. Headless Chromium rendered the widget into the host page. `useState` and `useEffect` worked, so the widget used the host's one React instance. Cold transpile took 22 ms; warm, 2 to 11 ms with an mtime cache. An npm import returns HTTP 422 `Cannot import "lodash": widgets may only import react and portyx`. A syntax error returns 422, and the binary stays up. Notes for Phase 18:
- Generate the `react` shim's named exports from `Object.keys(react)`.
- Pick the production JSX runtime (`Bun.build` inside the binary emits `jsxDEV`), or keep a `jsxDEV` shim.
- Pass line and column from `AggregateError.errors` or `result.logs`. `String(error)` gives only "Syntax Error".
- Key the cache on the mtimes of all bundled inputs, not only `tile.tsx`.
- CSS imports and sourcemaps are not tested.

So the fallback ("the formula depends on `bun` and runs core from source") is not needed.

**Rejected:**
- A tap that ships source and needs Bun: edits are lost on upgrade, and Bun's ad-hoc signature resets the Reminders grant.
- Fork + rebase, and a template repo: no precedent survives updates this way.
- An Intel build: Intel is Homebrew Tier 3 since September 2026.

**Port:** the binary's default port is 5050, the same as the launchd source install, so the Safari homepage does not change. `bun run start` from source keeps 37292.
