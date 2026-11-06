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
| [`docs/`](docs/) | User docs linked from the README (install, with-ai, customise, privacy, faq, comparison, contributing, data-and-backup, ai-backend). Keep them true when behaviour changes. `docs/customise.md` promises theme hooks (`.tile-*`, `.clock-time`, `.search-bar`, `.controls-strip` and more) to user themes: renaming one is a breaking change (`apps/web/src/theme-hooks.test.ts`). |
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
- `packages/shared` — types shared between web and daemon (the API contract). Optional fields tell the web why a tile is empty: `WeatherState.status` (`"no_location"`: no city is chosen, so nothing is fetched) and `NowPlayingState.available` (`false`: `media-control` is missing). `POST /api/config/restore` answers `RestoreResponse`: the restored config, plus `restoreNotes: RestoreNote[]` (`"ai_token_not_restored"`) only when a note applies.
- `apps/daemon/src/cli/` — the `portyx` command line (`serve`, `version`, `doctor`, `update`). `bun run build:binary` (`ops/build-binary.ts`) compiles it with the daemon and the embedded SPA into one binary, `dist/portyx`, which the Homebrew formula (`packaging/homebrew/`) installs. See [`DEVOPS.md`](DEVOPS.md).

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
