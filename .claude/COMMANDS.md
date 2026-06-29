# Key Commands

> The scripts assume the monorepo from Phase 0. Add gotchas inline — this file exists so a fresh session never has to guess how to run something.

```bash
# Install
bun install

# Development — runs web (Vite) + daemon (Hono) together
bun run dev              # web on :5173, daemon on :3000 (Vite proxies /api → :3000)
bun run dev:web          # web only
bun run dev:daemon       # daemon only (Bun --watch)

# Quality
bun run lint             # Biome check (lint + format check)
bun run lint:fix         # Biome check --write (auto-fix)
bun run format           # Biome format --write
bun run typecheck        # tsc --noEmit across every workspace (compilation gate)

# Testing — ALWAYS use `bun run test`, not `bun test` directly.
# Raw `bun test` globs the whole repo (including any temp/ fixtures) and skips
# env-file loading, so env-dependent tests fail confusingly. The `test` script
# is scoped to `apps packages` and loads .env.local — keep it the one entry point.
bun run test             # All tests
bun run test:web         # Web tests only
bun run test:daemon      # Daemon tests only

# Build & run always-on
bun run build            # builds the SPA; daemon serves it at :5050 in prod
bash ops/install.sh      # build + install/reload the launchd agents (see DEVOPS.md)
```

## Ports (convention)

| Service | Dev | Prod |
|---|---|---|
| Web (Vite dev) | `5173` | — (served by daemon) |
| Daemon (Hono API + SPA) | `3000` (API) | `5050` (API + SPA) |
| LLM gateway (`claude-code-proxy`) | `8787` | `8787` (localhost; Caddy fronts `:443`) |

## macOS tools the daemon shells out to

| Tool | Used for | Install |
|---|---|---|
| `lsof` | discovering listening localhost ports | built-in |
| `open` / `open -a` | launching URLs and native apps (shortcuts) | built-in |
| `nowplaying-cli` | reading + controlling Now Playing | `brew install nowplaying-cli` |
| `caddy` | TLS + reverse proxy for the LLM gateway | `brew install caddy` |

## Gotchas

- **Daemon is localhost-only.** Don't bind it to `0.0.0.0`; native capabilities (app launch, port scan) must never be remotely reachable. Network exposure is the LLM gateway's job, via Caddy.
- **`VITE_*` are build-time.** Changing one needs a rebuild, not a restart (Vite inlines them).
- **`nowplaying-cli` output is undocumented/loose** — parse defensively; it can return empty when nothing is playing.
- **Tests run per-package, never from root.** `bun run test` = `bun run --filter '*' test`; each app has `test: bun test`. Bun resolves the path aliases only when run inside the package dir, and each workspace `tsconfig.json` needs `baseUrl: "."` + `ignoreDeprecations: "6.0"` for that to work. A root-level `bun test apps packages` will fail with `Cannot find module '@web/...'`.
- **React component tests need the happy-dom preload** declared in `apps/web/bunfig.toml` (`[test] preload = ["./src/test-setup.ts"]`) — it's web-local, not in the root `bunfig.toml`. Without it, `document is not defined`.
- **IPv6 `localhost` gotcha.** The daemon binds `127.0.0.1` only, so anything connecting to it (the Vite proxy, curl checks) must use the IPv4 literal `127.0.0.1`, not `localhost` — macOS can resolve `localhost` to `::1` first and miss the daemon.
- **`hono/bun` `serveStatic({ path })` doesn't resolve absolute paths.** `serveStatic({ root: absoluteDir })` works for serving files, but the SPA `index.html` fallback via `serveStatic({ path: absolute })` silently 404s. The daemon's prod fallback uses a manual `new Response(Bun.file(indexHtml))` handler instead (see `apps/daemon/src/app.ts`), and guards `/api/*` so unknown API paths stay real 404s rather than returning the SPA shell.
- _Record non-obvious command behaviour here the moment you hit it._
