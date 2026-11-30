# Key Commands

> The scripts assume the monorepo from Phase 0. Add gotchas inline — this file exists so a fresh session never has to guess how to run something.

```bash
# Install
bun install

# Development — runs web (Vite) + daemon (Hono) together
bun run dev              # web on :37293, daemon on :37291 (Vite proxies /api → :37291)
bun run dev:web          # web only
bun run dev:daemon       # daemon only (Bun --watch)

# Quality
bun run lint             # Biome check (lint + format check)
bun run lint:fix         # Biome check --write (auto-fix)
bun run format           # Biome format --write
# GOTCHA: `bun run lint` currently FAILS repo-wide on a clean tree. package.json
# pins `@biomejs/biome: ^2.4.12` but the lockfile resolved 2.5.1, which reformats
# code and changed how `// biome-ignore` comments attach (they now bind to the
# *next* line, and element-level rules like useSemanticElements must sit above the
# element, not the attribute). This drift is pre-existing — not yours to fix mid-
# feature. Lint ONLY your changed files (`./node_modules/.bin/biome check --write <files>`),
# gate commits on `bun run typecheck` + the relevant package's tests, and stage
# files explicitly (never `git add -A` — the tree often holds parallel WIP). Real
# fix: pin Biome to an exact version + reformat in one dedicated commit.
bun run typecheck        # tsc --noEmit across every workspace (compilation gate)

# Testing — ALWAYS use `bun run test`, not `bun test` directly.
# Raw `bun test` at the repo root globs the whole repo (including any temp/ fixtures) and cannot resolve
# the `@web/` and `@daemon/` aliases, so tests fail confusingly. The `test` script
# runs `bun test` inside each package, so the path aliases resolve. The package scripts do not load
# .env.local, and tests inject fakes instead of calling the network. Keep `bun run test` the one entry point.
bun run test             # All tests (each package script passes --timeout 30000, the same limit CI uses)
bun run test:web         # Web tests only
bun run test:daemon      # Daemon tests only

# Build & run always-on
bun run build            # builds the SPA; daemon serves it at :5050 in prod
bun run start            # build SPA then launch daemon in production mode (NODE_ENV=production); use this when running the dashboard without launchd (e.g. quick prod smoke test)
bash ops/install.sh      # build + install/reload the launchd agents (see DEVOPS.md)
bun run build:binary     # dist/portyx: one arm64 binary (daemon + CLI + embedded SPA), no Bun at runtime. PORTYX_VERSION=1.2.3 sets the version. See DEVOPS.md "Compiled binary and Homebrew"
# GOTCHA: the binary always runs production rules (NODE_ENV is fixed at build time). Its default port is 5050, not 37292.
# Smoke-test it with a throwaway PORTYX_CONFIG_DIR + PORTYX_DISABLE_REMINDERS=1 on a spare port, never 5050/5051/8787.
```

## Ports (convention)

| Service | Dev | Prod |
|---|---|---|
| Web (Vite dev) | `37293` | — (served by daemon) |
| Daemon (Hono API + SPA) | `37291` (API) | `5050` (API + SPA): the launchd install and the compiled binary. `bun run start` uses `37292` |
| LLM gateway (`claude-code-proxy`) | `8787` | `8787` (localhost only; optional Caddy can front `:443`) |

## macOS tools the daemon shells out to

| Tool | Used for | Install |
|---|---|---|
| `lsof` | discovering listening localhost ports | built-in |
| `open` / `open -a` | launching URLs and native apps (shortcuts) | built-in |
| `sips` | downscaling wallpapers to web-optimised JPEGs (cached) | built-in |
| `media-control` | reading + controlling Now Playing | `brew install media-control` |
| `osascript` | the folder dialog (Settings) and the Apple Reminders bridge (to-dos) | built-in |

## Gotchas

- **Daemon is localhost-only.** Don't bind it to `0.0.0.0`; native capabilities (app launch, port scan) must never be remotely reachable. Reaching the LLM gateway from other devices is optional and is Caddy's job, never the daemon's.
- **Daemon dev script must load root `.env.local` explicitly.** Bun auto-loads `.env.local` from the current working directory; when `bun run --filter '*' dev` runs the daemon it cds to `apps/daemon/`, which has no `.env.local`. Without `--env-file ../../.env.local` in the daemon's `dev` script, `WALLPAPERS_DIR` and other root vars are never set. Note: the flag must be placed AFTER `run` — `bun run --env-file ../../.env.local src/index.ts` works; `bun --env-file ../../.env.local run src/index.ts` does NOT (triggers the help text and exits 0 silently).
- **`bun run --filter '*' dev` may only start one process.** In practice the combined `dev` command (which uses `--watch` in the daemon script) sometimes only surfaces daemon output. If Vite doesn't appear to start, run the two filters separately: `bun run --filter '@portyx/daemon' dev &` and `bun run --filter '@portyx/web' dev &`.
- **LLM gateway dev startup.** The binary lives at `ops/bin/claude-code-proxy` (pre-built; gitignored). For dev, start it manually: `HOST=127.0.0.1 PORT=8787 PROXY_API_KEY=$LLM_GATEWAY_TOKEN CLAUDE_MODEL=sonnet ops/bin/claude-code-proxy &`. In production, `ops/install.sh` handles the launchd plist.
- **The web build reads no `VITE_*` variable today.** If you add one, Vite inlines it at build time, so a change needs a rebuild, not a restart. Never put a secret in a `VITE_` variable.
- **`media-control` is used, not `nowplaying-cli`.** `nowplaying-cli` broke on macOS 15.4+ (Apple added MediaRemote entitlement checks that lock unentitled CLIs out, so `get` returns nothing). `media-control` reaches MediaRemote via an entitled system binary and works on 15.4+. Its `get` output is a single JSON object — parse defensively; it can be empty (`{}`) or absent when nothing is playing.
- **`media-control get` takes ~1–1.5 s per call.** MediaRemote IPC is slow. The effective Now Playing poll cycle is `nowPlaying interval (config) + ~1.5 s`, not just the config value — because `PollLoop` schedules the next tick *after* the previous one completes. Budget accordingly when reasoning about how quickly the tile reflects a track change.
- **Dev `bun --watch` leaks orphaned `media-control` stream processes.** A hot-reload replaces the daemon module without running `NowPlayingMonitor.stop()`, so the long-lived `media-control stream` child (a `/usr/bin/perl …/mediaremote-adapter.pl … stream` process) is orphaned (reparented to the bun daemon, never killed) and a fresh one spawns. They accumulate across reloads. Spot them with `pgrep -fl mediaremote-adapter`; **restart the dev daemon to clear them.** This is dev-only — prod (launchd, no `--watch`) calls `stop()` cleanly (`child.kill()` reaches the adapter directly, since `media-control` is a perl script that execs it) and launchd kills the process group.
- **Debugging Now Playing sync drift:** compare the daemon's cached view (`curl -s localhost:37291/api/nowplaying`) against ground truth (`media-control get --no-artwork`). To watch the raw stream as the daemon sees it, run it **on a pty** (`script` won't work headless) — a plain pipe block-buffers and hides the real timing. See DECISIONS.md "Now Playing … pty".
- **Tests run per-package, never from root.** `bun run test` = `bun run --filter '*' test`; each app has `test: bun test`. Bun resolves the path aliases only when run inside the package dir, and each workspace `tsconfig.json` needs `baseUrl: "."` + `ignoreDeprecations: "6.0"` for that to work. A root-level `bun test apps packages` will fail with `Cannot find module '@web/...'`.
- **React component tests need the happy-dom preload** declared in `apps/web/bunfig.toml` (`[test] preload = ["./src/test-setup.ts"]`) — it's web-local, not in the root `bunfig.toml`. Without it, `document is not defined`.
- **IPv6 `localhost` gotcha.** The daemon binds `127.0.0.1` only, so anything connecting to it (the Vite proxy, curl checks) must use the IPv4 literal `127.0.0.1`, not `localhost` — macOS can resolve `localhost` to `::1` first and miss the daemon.
- **`hono/bun` `serveStatic({ path })` doesn't resolve absolute paths.** `serveStatic({ root: absoluteDir })` works for serving files, but the SPA `index.html` fallback via `serveStatic({ path: absolute })` silently 404s. The daemon's prod fallback uses a manual `new Response(Bun.file(indexHtml))` handler instead (see `apps/daemon/src/app.ts`), and guards `/api/*` so unknown API paths stay real 404s rather than returning the SPA shell.
- **Visual check (screenshot the assembled dashboard).** Build the SPA, run the daemon in prod mode against throwaway dirs, and shoot it with headless Chrome:
  ```bash
  bun run build
  NODE_ENV=production DAEMON_PORT=5055 PORTYX_WEB_DIST="$PWD/apps/web/dist" \
    PORTYX_CONFIG_DIR=/tmp/pcfg PORTYX_CACHE_DIR=/tmp/pcache \
    WALLPAPERS_DIR="$HOME/Pictures/wallpapers" bun run apps/daemon/src/index.ts &
  curl -s -o /dev/null "http://127.0.0.1:5055/api/wallpapers/<first-file>.jpg"  # pre-warm sips cache
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new \
    --hide-scrollbars --window-size=1440,900 --virtual-time-budget=4000 \
    --screenshot=shot.png "http://127.0.0.1:5055/"
  pkill -f "apps/daemon/src/index.ts"
  ```
  `--virtual-time-budget` lets fetches + entrance animations settle; pre-warming the wallpaper avoids a blank background while `sips` runs. `--headless=new` renders `backdrop-filter` (the glass blur) correctly. **Gotcha:** the SPA opens a persistent `/api/events` SSE stream, so `--virtual-time-budget` never "settles" and Chrome can hang without writing the PNG. Pass `--user-data-dir=<throwaway>` (a running Chrome with the default profile also blocks `--headless=new`), and note that `timeout` isn't on macOS (use `gtimeout` or just background + poll). To screenshot a tile that needs live native data the daemon can't produce here (e.g. Now Playing without `media-control`), drop a throwaway script **inside `apps/daemon/src/`** (so `@daemon/*` aliases resolve — they only resolve within the package dir) that builds `createApp` with a fake-probe monitor, and delete it after.
- **React Testing Library auto-cleanup doesn't fire under `bun test`.** Component test files must `import { cleanup } from "@testing-library/react"` and call `afterEach(cleanup)` themselves, or renders accumulate in the shared happy-dom and queries like `getByLabelText` match leftovers from earlier tests. Putting `afterEach(cleanup)` in the `test-setup.ts` preload instead **breaks** it (`document` goes undefined mid-test) — keep cleanup local to each rendering test file.
- **happy-dom has no `EventSource`.** Hooks that open SSE must guard `if (typeof EventSource === "undefined") return;` (see `apps/web/src/hooks/use-daemon-events.ts`) or component tests that mount them throw `EventSource is not defined`.
- **`Bun.serve(...).port` is typed `number | undefined`.** Narrow it (`if (port === undefined) throw …`) before passing to a `number` param in tests, or `tsc` fails.
- **Fire-and-forget background work outlives the test that triggered it.** A route that does `void monitor.warm()` (e.g. the shortcuts route warming favicons) keeps running after the test returns; if its `afterEach` `rm`s the temp cache dir, the background disk write rejects with `ENOENT` mid-`rename` and surfaces as an "Unhandled error between tests". Guard such background work at the call site (`void monitor.warm().catch(() => {})`) — which is also correct in prod (a disk/network hiccup must never crash the daemon) — rather than awaiting it in the test.
- **bun:test `expect(nullable).toBe(value)` fails TypeScript.** `bun:test` has special overloads for `null` / `undefined` in `expect()`. If the actual value is typed `T | null`, `toBe(someT)` produces "No overload matches this call" even though the test runs fine. Fix: initialize assertion variables as the non-nullable type (e.g. `let lat = 0` not `let lat: number | null = null`), or use a sentinel (`?? -999`) to force a non-nullable type before the assertion.
- **`VITE_*` vars come from the repo-root `.env.local`, not `apps/web/`.** `apps/web/vite.config.ts` sets `envDir` to the monorepo root, because `vite build` runs with cwd `apps/web`. No `VITE_` variable is read today. The AI token is held by the daemon (`<config dir>/ai-token`), never inlined in the bundle. To check env inlining, run `printf 'VITE_X=marker\n' > .env.local && bun run build && grep -rl marker apps/web/dist`, then delete the line.
- **Agentation MCP setup (one-time).** To connect the Agentation dev-overlay (rendered in `App.tsx` only when `import.meta.hot` is defined) to Claude Code so annotations land as context: `npx add-mcp "npx -y agentation-mcp server"`. Only needs running once per machine; after that `bun run dev` automatically exposes the overlay.
- _Record non-obvious command behaviour here the moment you hit it._
