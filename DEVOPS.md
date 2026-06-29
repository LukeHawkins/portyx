# DEVOPS.md — Running Personal Dash

How Personal Dash is hosted and kept always-on. The target is **this Mac**, with the daemon and the LLM gateway running as **`launchd` agents** so they survive logout and reboot. There is **no Docker, no Pi, no CI auto-deploy** — see [`DECISIONS.md`](DECISIONS.md) for why.

## Hosts / processes

| Process | What | How it runs | Binds |
|---|---|---|---|
| **daemon** | `apps/daemon` (Bun/Hono) — native I/O, config, weather, serves the built SPA | launchd user agent | `http://localhost:5050` |
| **claude-code-proxy** | Rust OpenAI-compatible gateway over Claude Code | launchd user agent | `http://localhost:8787` (localhost only) |
| **Caddy** | TLS + reverse proxy in front of the gateway | launchd / `brew services` | `:443` → proxy |

Ports are the convention in [`.claude/COMMANDS.md`](.claude/COMMANDS.md). The daemon serves the SPA and the API on the **same** port in production (5050); in dev, Vite runs on 5173 and proxies `/api` to the daemon on 3000.

## Prerequisites (one-time)

```bash
brew install caddy nowplaying-cli         # Caddy (TLS/proxy), media state/control
# Claude Code CLI must be installed and logged in (the proxy shells out to `claude`).
# Build the LLM gateway from source (Rust) — see "LLM gateway" below.
```

## launchd agents

Agents live in `~/Library/LaunchAgents/` as `eu.lukehawkins.personal-dash.*.plist`. The repo keeps templates + an installer under `ops/` (created in Phase 1). Pattern:

```bash
# Install / reload an agent
cp ops/launchd/eu.lukehawkins.personal-dash.daemon.plist ~/Library/LaunchAgents/
launchctl unload ~/Library/LaunchAgents/eu.lukehawkins.personal-dash.daemon.plist 2>/dev/null
launchctl load   ~/Library/LaunchAgents/eu.lukehawkins.personal-dash.daemon.plist

# Status / logs
launchctl list | grep personal-dash
tail -f ~/Library/Logs/personal-dash/daemon.log
```

Each plist sets `RunAtLoad` + `KeepAlive` (restart on crash), an absolute `bun` path, the repo working dir, and stdout/stderr to `~/Library/Logs/personal-dash/`. `ops/install.sh` builds the SPA, installs both plists, and (re)loads them.

## Making it your Safari new tab

1. `bun run build` → daemon serves the SPA at `http://localhost:5050`.
2. Safari → Settings → **General**:
   - **Homepage**: `http://localhost:5050`
   - **New windows open with**: Homepage
   - **New tabs open with**: Homepage
3. Reduce-transparency/reduced-motion are read from system settings by the SPA — nothing to configure.

> Safari restricts true new-tab overrides, so the Homepage route is intentional. If the daemon is down, Safari shows its error page — `launchd` `KeepAlive` keeps that rare.

## LLM gateway (claude-code-proxy + Caddy)

Stood up in **Phase 2**. Summary of the moving parts:

- **Build**: clone `i-am-logger/claude-code-proxy`, `cargo build --release`, copy the single binary to `ops/bin/` (or `/usr/local/bin`). Licence: **CC BY-NC-SA 4.0 — non-commercial** (see `DECISIONS.md`).
- **Config / secrets**: bearer token + model mapping via env (`.env.local`, never committed). The proxy binds to `localhost:8787` only.
- **Caddy** (`ops/Caddyfile`) terminates TLS and reverse-proxies a hostname → `localhost:8787`, so other devices/services reach it as a normal OpenAI endpoint. Reload: `caddy reload --config ops/Caddyfile`.
- **Verify**:
  ```bash
  curl -s http://localhost:8787/v1/chat/completions \
    -H "Authorization: Bearer $LLM_GATEWAY_TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"model":"sonnet","messages":[{"role":"user","content":"ping"}]}'
  ```
- **Network exposure (optional, later):** the existing personal Cloudflare Tunnel could front Caddy to reach the gateway off-LAN. Not required for the MVP; keep it localhost/LAN until needed.

## Environment variables

- **File**: `.env.local` (dev) — never committed. Template: `.env.example` (keep in sync when adding a var).
- `VITE_*` vars are **build-time** — Vite inlines them at `vite build`; changing one means a rebuild, not a restart.
- After changing the daemon's env, reload its agent: `launchctl kickstart -k gui/$(id -u)/eu.lukehawkins.personal-dash.daemon`.

## Observability

```bash
tail -f ~/Library/Logs/personal-dash/daemon.log
tail -f ~/Library/Logs/personal-dash/gateway.log
launchctl print gui/$(id -u)/eu.lukehawkins.personal-dash.daemon | head -40   # state, last exit
lsof -iTCP -sTCP:LISTEN -P -n | grep -E '5050|8787'                            # are they up?
```

## Migration log

- _Record host changes, domain/tunnel moves, and other one-time infra events here with dates._
