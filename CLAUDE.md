# CLAUDE.md — Portyx

**A slick, fully-custom browser new-tab dashboard for this Mac — live localhost service monitor, custom shortcuts (open URLs *or* native apps), native Now Playing, and weather — backed by an always-on local daemon that doubles as the machine's general-purpose local server (incl. an OpenAI-compatible LLM gateway over Claude Code).**

> The project name lives in a few centralised places (root `package.json` `name`, this title, the `eu.lukehawkins.portyx.*` launchd/config identifiers), so any future rebrand is a cheap find-and-replace.

## Reference files — read when relevant

| File | When to read |
|---|---|
| [`PLAN.md`](PLAN.md) | The phased build plan. The source of truth for what to build next. |
| [`DECISIONS.md`](DECISIONS.md) | Architectural & product decisions and the reasoning behind them. Read before changing anything these touch. |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | System shape, data flow, module map. |
| [`STACK.md`](STACK.md) | Every technology choice and *why* (plus what was rejected). |
| [`DESIGN.md`](DESIGN.md) | Visual language and art direction. Read for any UI work. |
| [`DEVOPS.md`](DEVOPS.md) | macOS launchd agents, the LLM gateway (Caddy is optional). Read for anything infra. |
| [`docs/`](docs/) | User docs linked from the README (install, with-ai, customise, how-it-works, privacy, faq, comparison, contributing, data-and-backup, ai-backend). [`docs/brand/`](docs/brand/README.md) holds the brand files (mark, wordmark, lockup, favicon) and the brand guide. Keep them true when behaviour changes. [`llms.txt`](llms.txt) (repo root) is the index of these docs for AI tools and search: keep its summary and links true when a doc is added, renamed or removed. `docs/customise.md` promises theme hooks (`.tile-*`, `.tile-widget-<id>`, `.bento-*`, `.clock-time`, `.search-bar`, `.controls-strip` and more) to user themes: renaming one is a breaking change (`apps/web/src/theme-hooks.test.ts`). The generated rice guide (`apps/daemon/src/services/rice-guides-text.ts`) must agree with `docs/customise.md`. |
| [`.claude/COMMANDS.md`](.claude/COMMANDS.md) | All dev/test/build/run commands with their gotchas. |
| [`.claude/CONVENTIONS.md`](.claude/CONVENTIONS.md) | TypeScript, API, UI, state, formatting rules. |
| [`.claude/AI_WORKFLOW.md`](.claude/AI_WORKFLOW.md) | Phase execution protocol, file structure, reading code first. |
| [`.claude/TESTING.md`](.claude/TESTING.md) | What to test and how — tests are how you verify your own work. |
| [`.claude/design-reference/`](.claude/design-reference/) | Quality guides so UI doesn't look AI-generated. Read for design work. |

## Tech stack

| Layer | Technology |
|---|---|
| Runtime / PM / test | **Bun** (latest) |
| Language | **TypeScript** (strict) |
| Frontend | **React + Vite**, **Tailwind + shadcn/ui**, Zustand, TanStack Query, Lucide |
| Daemon API | **Hono** on Bun (always-on **launchd** agent on this Mac) |
| Persistence | **Flat JSON store** on disk (`bun:sqlite` is the upgrade path — not Postgres) |
| LLM gateway | **`claude-code-proxy`** (Rust) → OpenAI-compatible endpoint (optional Caddy in front, only for access from other devices) |
| Lint + format | **Biome** |
| Deployment | **launchd** agents on macOS (not Docker/Pi) — see [`DEVOPS.md`](DEVOPS.md) |

See [`STACK.md`](STACK.md) for why each was chosen and what was rejected.

## Project shape

Bun-workspaces monorepo:

- `apps/web` — the React/Vite SPA (the dashboard). Talks only to the daemon over localhost.
- `apps/daemon` — the always-on Hono server. The **only** thing with native access (port scan, Now Playing, app launch, file system). Serves the built SPA in production.
- `packages/shared`: types shared between web and daemon (the API contract). `looks.ts` holds the 3 looks (`LOOKS`, `lookOf`, `DEFAULT_LOOK`) and the hideable tile ids (`HIDEABLE_TILES`). `Settings.hiddenTiles` stores them: absent means nothing hidden (Full), the daemon validates unique known ids, and export, import and backup carry it. Optional fields tell the web why a tile is empty: `WeatherState.status` (`"no_location"`: no city is chosen, so nothing is fetched) and `NowPlayingState.available` (`false`: `media-control` is missing). `POST /api/config/restore` and `POST /api/config/import` answer `RestoreResponse`: the config, plus `restoreNotes: RestoreNote[]` only when a note applies. The notes are `ai_token_not_restored`, `gateway_not_restored`, `widgets_off`, `rice_files_replaced` and `theme_incoming`. Their data fields are `widgetsOff` (ids of widgets that arrived, now in `disabledWidgets`), `replacedFiles` with `replacedDir`, and `themeIncoming`. `widgets.ts` is the user widgets contract (manifest, `WidgetsResponse`, the fetch proxy codes). `theme.ts` holds the theme state, including `incoming`. `backup.ts` holds the export envelope with the rice bundle (`rice: { files }`).
- `apps/web/src/widgets/`: the user widgets module. Each widget runs in a sandboxed iframe: `widget-frame.tsx` (the `iframe` with `sandbox="allow-scripts"`), `host-bridge.ts` (the page side of the `postMessage` bridge: data through the proxy, height, links, theme tokens), `runtime.tsx`, `frame-bridge.ts` and `frame-guards.ts` (INSIDE the frame: the bootstrap, the frame side, and the best-effort guards that remove WebRTC, preconnect-style links and history moves before widget code runs; the build maps `react` to `preact/compat`, output `widget-runtime.js`), `kit.tsx` (the kit a widget imports as `portyx`, put on `window.__portyxKit` inside the frame), `widget-tile.tsx` (the glass card, the header from the manifest, the error card, the clock face), `placement.ts` (which widget replaces a tile or joins a column). Looks: `lib/use-look.ts` (hidden tiles from `settings.hiddenTiles`, a preview override, a localStorage cache for first paint), `lib/use-calm-wake.ts` (Calm shows search and controls on pointer move or focus), `components/look-picker.tsx` and `settings-layout-section.tsx` (Settings > Layout), the welcome card's "Pick a look" step; a hidden tile is not rendered and makes no data request; the bento root carries `data-look`. About: `components/about-content.tsx` is the one About block (the brand lockup, version, description, links to lukehawkins.eu, GitHub and the licence), used by the info-button modal only (Settings has no About section); `components/external-link.tsx` is the small outbound link shared with the welcome card footer. Brand: `components/brand-mark.tsx` holds `BrandMark` and `BrandLockup`, inline SVG made from `docs/brand/*-accent.svg` (ink follows `currentColor`, port and period stay `#FF5A1F`); the lockup is in About and at the top of the welcome card (a mini About: description, "Made by Luke Hawkins", 2 links). The kit types are `packages/shared/src/widget-kit-dts.ts`: keep both in step.
- `apps/daemon/src/cli/`: the `portyx` command line (`serve`, `version`, `doctor`, `update`, `init`, `widget new <id>`, `check`). `bun run build:binary` (`ops/build-binary.ts`) compiles it with the daemon and the embedded SPA into one binary, `dist/portyx`, which the Homebrew formula (`packaging/homebrew/`) installs. See [`DEVOPS.md`](DEVOPS.md).
- **User widgets** (rice folder `~/.config/portyx/widgets/<id>/{tile.tsx, widget.json}`; a Homebrew install needs no clone). The daemon (`services/widget-store.ts`, `widget-compiler.ts`, `widget-manifest.ts`) scans, validates and compiles them with `Bun.build` at runtime. Routes: `GET /api/widgets` (`routes/widgets.ts`), `GET /widgets/<id>/frame?v=<hash>` (the sandboxed frame document, `services/widget-frame.ts`, with its own CSP), `GET /widgets/runtime.js?v=<hash>` (the cached runtime, the one cross-site path the request guard allows), and the proxy `GET /api/widgets/<id>/fetch?url=` (`routes/widget-fetch.ts`: manifest `hosts` only). Every change is pushed as the `widgets` SSE event (payload `WidgetsResponse`). A new browser gets the current list on connect, and a change of `settings.disabledWidgets` pushes it again. A widget may replace a built-in tile, `clock` included (the clock card keeps its search bar and controls strip), or join a column. Widgets that arrive by import or restore start off. A widget runs in a sandbox with no direct network, no remote images and no `localStorage`, but it is not total (WebRTC and link preconnect can leak small data, a loop freezes the tab; see `SECURITY.md` "Limits of the sandbox"; never write "cannot send data anywhere"); the rules a widget author follows are in `services/rice-guides-text.ts` (keep it true when the sandbox changes). See [`ARCHITECTURE.md`](ARCHITECTURE.md), [`SECURITY.md`](SECURITY.md) and [`CONFIG-BACKUP.md`](CONFIG-BACKUP.md).
- **Rice guides** (`services/rice-guides.ts`, text in `rice-guides-text.ts`): `AGENTS.md`, `CLAUDE.md` and `widgets/portyx.d.ts`, written into the rice folder. `portyx init`, `portyx widget new`, Settings > Background > Open folder and the daemon start (when the folder exists) write them. A file is rewritten only while its first (marker) line stays. Never in exports or backups.
- **Update check** (`apps/daemon/src/services/update-check.ts`, route `GET /api/update` in `routes/update.ts`, type `UpdateState` in `packages/shared/src/update.ts`, notice `apps/web/src/components/update-notice.tsx`). One anonymous `GET` a day to the GitHub `releases/latest` API, the first a few minutes after start (unref'd timer, nothing on the start path). Silent on errors, keeps the last good result. No request when `settings.updateCheck === false` (absent = on), `PORTYX_UPDATE_CHECK=off`, or the version is `dev`. `settings.dismissedUpdate` is the version whose notice the user closed. The notice (bottom-right, `role="status"`) fetches `/api/update` once on load, never polls, hides over the welcome card, and only informs: a copy button for `portyx update` and a link to the release page. The Settings switch is "Check for updates" in Advanced. Tests inject the fetch function: never a real request. Keep README, `docs/privacy.md`, `docs/how-it-works.md`, `SECURITY.md` and the FAQ true when this changes.

The Rust `claude-code-proxy` (with optional Caddy) is a **separate** always-on service, not part of this monorepo, the dashboard treats it as a drop-in OpenAI endpoint.

## Commit rules — MANDATORY

- **Commit after every completed task.** Done and building clean → commit immediately. Never batch. 5 tasks = 5 commits. Hard rule.
- **NEVER add Co-Authored-By, Signed-off-by, or any AI attribution.** Commits are authored solely by the git user config (`Luke Hawkins <hi@lukehawkins.eu>` — set repo-locally; the global config is a different identity). No exceptions.
- **Commit message format**: short imperative summary (e.g. `Add launchd plist for daemon`). No `feat:`/`chore:` prefixes.
- **Always verify before committing.** Failing tests or broken compilation = fix first.
- **`bun run test` must pass before any commit** (not raw `bun test` — see [`.claude/COMMANDS.md`](.claude/COMMANDS.md) for why).

## CLAUDE.md update rule — MANDATORY

**Every commit that changes architecture, adds/removes files, modifies prop chains, or alters data flow MUST update the relevant `CLAUDE.md` in the same commit.** Commits that change visual aesthetics or UI component styles also update [`DESIGN.md`](DESIGN.md). Treat docs like a failing test — the commit isn't done until docs match reality.

## Important context

- **MVP mindset**: ship fast, iterate. It's a personal tool — but it must feel premium (see the north-star test in `PLAN.md`).
- **Performance is a feature.** It's always-on and it's a new-tab page: the daemon must idle near-zero CPU, and the SPA must paint fast. No heavy polling loops — prefer SSE push and sensible intervals.
- **The daemon is the trust boundary.** It binds to **localhost only**. Anything native (launching apps, scanning ports, reading Now Playing) lives there, never in the browser, and must treat its inputs as untrusted.
- **One concern per file**, explicit barrel exports, flat over deep, co-located tests. See [`.claude/AI_WORKFLOW.md`](.claude/AI_WORKFLOW.md).
- **Read before you write.** Always read a file before modifying it, and read what a step depends on before implementing it.
- **macOS-specific by design.** Native bits shell out to macOS tools (`lsof`, `open`, `media-control`). This is not portable, and that's fine.
- `temp/` (if present) is reference material only — read from it, never modify it.
