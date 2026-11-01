# DEVOPS.md — Running Portyx

How Portyx is hosted and kept always-on. The target is **this Mac**, with the daemon and the LLM gateway running as **`launchd` agents** so they survive logout and reboot. There is **no Docker, no Pi, no CI auto-deploy** — see [`DECISIONS.md`](DECISIONS.md) for why.

## Hosts / processes

| Process | What | How it runs | Binds |
|---|---|---|---|
| **daemon** | `apps/daemon` (Bun/Hono) — native I/O, config, weather, serves the built SPA | launchd user agent | `http://localhost:37292` |
| **claude-code-proxy** | Rust OpenAI-compatible gateway over Claude Code | launchd user agent | `http://localhost:8787` (localhost only) |
| **Caddy** | TLS + reverse proxy in front of the gateway | launchd / `brew services` | `:443` → proxy |

Ports are the convention in [`.claude/COMMANDS.md`](.claude/COMMANDS.md). The daemon serves the SPA and the API on the **same** port in production (37292); in dev, Vite runs on 37293 and proxies `/api` to the daemon on 37291. The assistant calls the daemon proxy `/api/ai/v1/*`, which forwards to the gateway (claude-code-proxy has no CORS), so no extra Vite proxy is needed.

## Prerequisites (one-time)

```bash
brew install caddy media-control          # Caddy (TLS/proxy), media state/control (MediaRemote-entitled; works on macOS 15.4+)
# Claude Code CLI must be installed and logged in (the proxy shells out to `claude`).
# Build the LLM gateway from source (Rust) — see "LLM gateway" below.
```

## launchd agents

Agents live in `~/Library/LaunchAgents/` as `eu.lukehawkins.portyx.*.plist` (`daemon` + `gateway`). The repo keeps **templates** under `ops/launchd/` and one installer at `ops/install.sh`. Templates carry placeholders the installer substitutes with this machine's values, so they stay machine-agnostic and committable: the daemon uses `__BUN__`, `__BUN_DIR__`, `__WORKDIR__`, `__HOME__`; the gateway uses `__WORKDIR__`, `__HOME__`, `__CLAUDE_DIR__`, `__CLAUDE_MODEL__`, and `__LLM_GATEWAY_TOKEN__` (the bearer token, read from `.env.local` and written only into the installed copy — `chmod 600`, never committed).

```bash
# Install / reload the daemon agent (build SPA → render plist → (re)load)
bash ops/install.sh

# Status / logs
launchctl list | grep portyx
tail -f ~/Library/Logs/portyx/daemon.log
```

`ops/install.sh` builds the SPA, renders both plists into `~/Library/LaunchAgents/`, and (re)loads the agents — idempotent, safe to re-run after `git pull`. Both set `RunAtLoad` + `KeepAlive` (restart on crash) and log to `~/Library/Logs/portyx/`. The **daemon** plist sets `NODE_ENV=production`, `DAEMON_PORT=5050`, `PORTYX_WEB_DIST` (the built SPA), and `WorkingDirectory` = `apps/daemon` (so Bun resolves its tsconfig aliases). The **gateway** plist runs `ops/bin/claude-code-proxy` with `HOST=127.0.0.1`, `PORT=8787`, `CLAUDE_MODEL`, and `PROXY_API_KEY`; it is **skipped with a hint** (the daemon still installs) if the binary is unbuilt, `claude` isn't on `PATH`, or `LLM_GATEWAY_TOKEN` is unset.

## Reminders permission (to-do sync)

The to-do list syncs through the macOS **Reminders** app — the daemon shells out to `osascript` (DECISIONS.md), and Reminders carries to-dos to iPhone over iCloud. The first time the daemon scripts Reminders, macOS shows a **one-time Automation consent prompt** ("…wants to control Reminders"). Because the daemon runs as a **LaunchAgent in your GUI session**, it can present that prompt — approve it once. The grant is per-executable (the daemon's `bun`), so it sticks across restarts.

- **Check / re-grant:** System Settings → Privacy & Security → **Automation** → enable **Reminders** under the daemon's entry (the underlying data toggle is under Privacy & Security → **Reminders**).
- **Denial fails quietly.** Without the grant the to-do list still works locally — the daemon keeps its own cache and never crashes — it just won't sync to Reminders/iPhone until you approve. (Re-grant, then it reconciles on the next poll.)
- To-dos persist in `~/Library/Application Support/portyx/todos.json` (next to `config.json`); v1 syncs the account's **default** Reminders list.
- **Dev vs installed agent:** running the daemon from a terminal (`bun dev`) attaches the grant to the terminal app, not the launchd `bun` — so a dev grant and the installed-agent grant are tracked separately.

## Making it your Safari new tab

1. `bash ops/install.sh` → the daemon agent comes up and serves the SPA at `http://localhost:5050` (it builds the SPA as part of install). Confirm it's up first:
   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:5050/        # expect 200
   ```
2. Safari → Settings → **General**:
   - **Homepage**: `http://localhost:5050`
   - **New windows open with**: Homepage
   - **New tabs open with**: Homepage
3. Reduce-transparency/reduced-motion are read from system settings by the SPA — nothing to configure.

**Verify the takeover:** open a new Safari window (⌘N) and a new tab (⌘T) — both should load the Portyx dashboard, not Safari's Start Page or Favourites.

> Safari restricts true new-tab overrides, so the Homepage route is intentional — "New tabs open with → Homepage" is the closest supported behaviour. (Safari has no real new-tab API without an extension; this is the zero-extension path.) If the daemon is down, Safari shows its error page — `launchd` `KeepAlive` keeps that rare.

> **Point the always-on tab at the prod launchd daemon, not the Vite dev server.** The new-tab page is open all day, so it must be the production build (minified, React *production* mode, no HMR socket, no file-watch). Running the dev stack (`bun dev`: Vite on 37293 + `bun --watch` daemon on 37291) as your daily dashboard is a perf anti-pattern — React dev mode alone roughly doubles render cost, on top of HMR + watch overhead. Dev is for development; the launchd agent (37292) is what your new tab should load. (Diagnosing: the daemon shows as a `bun` process and the tab as a WebKit *content* process named by its URL — both should be near-idle; if "slow laptop" symptoms appear, check for unrelated fleet/MDM agents first.)

## LLM gateway (claude-code-proxy + Caddy)

Stood up in **Phase 2**. An always-on Rust `claude-code-proxy` exposes an OpenAI-compatible endpoint over the Claude Code CLI on `localhost:8787`; Caddy optionally fronts it for TLS/network exposure. The proxy shells out to `claude --print` — Claude Code must be installed and logged in. `claude` is a **self-contained native binary** (not a node script), so the gateway plist's restricted `PATH` only needs `__CLAUDE_DIR__` (where the installer found `claude`) — no `node`/version-manager paths required.

End-to-end the first time:

```bash
bash ops/build-gateway.sh          # 1. build the binary → ops/bin/ (needs Rust)
#                                     2. set LLM_GATEWAY_TOKEN in .env.local
bash ops/verify-gateway.sh         # 3. smoke-test it (ephemeral port + token)
bash ops/install.sh                # 4. install/reload the launchd agent on :8787
```

- **Build**: `bash ops/build-gateway.sh` — clones the pinned tag (`claude-code-proxy-v0.4.0`) of `i-am-logger/claude-code-proxy`, `cargo build --release`, drops the single binary into `ops/bin/` (gitignored; needs the Rust toolchain). Licence: **CC BY-NC-SA 4.0 — non-commercial** (see `DECISIONS.md`); the dashboard only talks HTTP to it and does not inherit the licence.
- **Config / secrets**: the bearer token is `LLM_GATEWAY_TOKEN` in `.env.local` (never committed; a strong random value — generated with `openssl rand -hex 24`). `ops/install.sh` reads it and injects it into the rendered gateway plist as the proxy's `PROXY_API_KEY` (the installed plist is `chmod 600`). Default model is `CLAUDE_MODEL` (defaults to `sonnet`); per-request `opus`/`sonnet`/`haiku` in the `model` field still wins. The proxy binds `127.0.0.1:8787` only. The **daemon** holds the token the dashboard uses: `ops/install.sh` copies `LLM_GATEWAY_TOKEN` (or `VITE_GATEWAY_TOKEN`) once into `<config dir>/ai-token` (`~/Library/Application Support/portyx/ai-token`, mode 0600). It never overwrites an existing file and never prints the token. To rotate it, change the token in Settings (`PUT /api/ai/token`), or delete the file and re-run the installer. Env `PORTYX_AI_TOKEN` is the fallback when no file exists. `VITE_GATEWAY_TOKEN` is no longer read by the web build, so the token is not in the bundle. The browser calls the daemon proxy `/api/ai/v1/chat/completions`; the daemon forwards to `settings.gateway.baseUrl` (empty means `http://127.0.0.1:8787`).
- **Verify**: `bash ops/verify-gateway.sh` exercises health, auth rejection, a non-streaming completion, and an SSE stream against a throwaway instance. Against the running agent, hit it directly:
  ```bash
  curl -s http://localhost:8787/v1/chat/completions \
    -H "Authorization: Bearer $LLM_GATEWAY_TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"model":"sonnet","messages":[{"role":"user","content":"ping"}]}'
  # add  "stream":true  for SSE
  ```
- **Caddy (optional)** (`ops/Caddyfile`) terminates TLS and reverse-proxies a hostname → `localhost:8787` so other devices reach it as a normal OpenAI endpoint. Only needed for LAN/remote access — the local SPA calls `http://localhost:8787` directly, so the MVP doesn't depend on it. Edit the site address, then `caddy validate --config ops/Caddyfile` and `caddy reload --config ops/Caddyfile`.
- **Network exposure (optional, later):** the existing personal Cloudflare Tunnel could front Caddy to reach the gateway off-LAN. Not required for the MVP; keep it localhost/LAN until needed. The AI bearer token is already server-side (daemon proxy), so it never ships in the browser bundle.

## Environment variables

- **File**: `.env.local` (dev) — never committed. Template: `.env.example` (keep in sync when adding a var).
- `VITE_*` vars are **build-time** — Vite inlines them at `vite build`; changing one means a rebuild, not a restart. They're read from the repo-root `.env.local` via Vite's `envDir` (set in `apps/web/vite.config.ts`, since the file lives at the root not in `apps/web`). The AI assistant needs no build-time variable: set `LLM_GATEWAY_TOKEN` in `.env.local` and run `ops/install.sh`, which stores it for the daemon.
- `PORTYX_BACKUP_DIR` (optional, daemon): absolute folder for automatic config backups (`config-<timestamp>.json`, newest 20 kept). Used only when `settings.backupDir` is not set in the app. Unset and no setting means backup is off. See [CONFIG-BACKUP.md](CONFIG-BACKUP.md).
- `PORTYX_DISABLE_REMINDERS=1` (optional, daemon): the daemon never calls Apple Reminders (no poll, no `osascript`). To-dos use only the local `todos.json`. Set it on preview or test daemons that share the Mac with the real one. **Also give that daemon its own `PORTYX_CONFIG_DIR`**: new to-dos made while it runs stay `pending` (never synced), and a normal daemon on the same `todos.json` would later push them to Reminders.
- `PORTYX_CONFIG_DIR` (optional, daemon): folder for `config.json` and `todos.json`. Default `~/Library/Application Support/portyx`.
- `PORTYX_RICE_DIR` (optional, daemon): the rice folder. It holds `theme.css`, which the daemon serves at `/api/theme.css` and watches for live reload. Default `~/.config/portyx/`. The daemon never creates it. A missing folder or file means no theme. A preview or test daemon should set its own folder. The daemon also watches `config.json` in `PORTYX_CONFIG_DIR` and reloads valid outside edits.
- `ops/install.sh` copies `PORTYX_BACKUP_DIR` (from the environment, else `.env.local`) into the daemon plist, like `WALLPAPERS_DIR`.
- `WALLPAPERS_DIR` is now only a fallback. The folder the user picks in Settings (`settings.wallpapersDir`) wins; the env var applies only while that setting is empty. portyx ships no wallpaper images, so with neither set the background is a gradient. Changing the folder in Settings needs no restart or reinstall.
- After changing an agent's env, reload it: `launchctl kickstart -k gui/$(id -u)/eu.lukehawkins.portyx.daemon` (or `.gateway`). Changing `LLM_GATEWAY_TOKEN`/`CLAUDE_MODEL` means re-running `bash ops/install.sh` so the rendered gateway plist picks up the new value.

## Observability

```bash
tail -f ~/Library/Logs/portyx/daemon.log
tail -f ~/Library/Logs/portyx/gateway.log
launchctl print gui/$(id -u)/eu.lukehawkins.portyx.daemon | head -40   # state, last exit
lsof -iTCP -sTCP:LISTEN -P -n | grep -E '5050|8787'                            # are they up?
```

## Migration log

- _Record host changes, domain/tunnel moves, and other one-time infra events here with dates._
