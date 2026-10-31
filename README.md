# Portyx

A slick, fully-custom browser **new-tab dashboard** for this Mac — a frosted bento grid over a liquid-gradient wallpaper showing a live **localhost service monitor**, custom **shortcuts** (open URLs *or* launch native apps), native **Now Playing**, the **clock/search**, and **weather**. It's backed by an always-on local **daemon** that doubles as the machine's general-purpose local server, including an OpenAI-compatible **LLM gateway** over Claude Code.

## How it works

The browser can't scan ports, read native media, or launch apps — so a small **always-on daemon** (Bun/Hono, a macOS `launchd` agent) provides those over a localhost API, and Safari's homepage is pointed at it. A separate Rust `claude-code-proxy` behind Caddy serves the LLM gateway. See [`ARCHITECTURE.md`](ARCHITECTURE.md).

## Quick Start

### Prerequisites

- [Bun](https://bun.sh/)
- macOS tools: `brew install caddy media-control`
- Claude Code CLI (logged in) — for the LLM gateway

### Setup

```bash
bun install
cp .env.example .env.local        # then fill in values
bun run dev                        # web on :5173 (proxying /api → daemon on :3000)
```

To run it always-on as your Safari new tab, see [`DEVOPS.md`](DEVOPS.md).

## Where your data lives and how to move it to a new Mac

| Data | Location |
|---|---|
| Shortcuts, pinned services, settings | `~/Library/Application Support/portyx/config.json` (or `PORTYX_CONFIG_DIR`) |
| To-dos | `todos.json` in the same folder (also synced to Apple Reminders) |
| Favicon and title cache | `~/Library/Caches/portyx/` (rebuilt on its own) |

A general Mac backup often skips `Application Support`, so portyx has its own backup:

- **Export:** Settings, "Export config" saves one JSON file. "Import config" loads it.
- **Automatic backup:** pick a backup folder in Settings (a synced folder such as iCloud or a Cloud drive is best), or set `PORTYX_BACKUP_DIR` in `.env.local` before you run `ops/install.sh`. The daemon then saves a timestamped copy after each change and keeps the newest 20.
- **New Mac:** install portyx, set the same backup folder, and open the app. A fresh config offers "Restore from backup". Or use "Import config" with an exported file.

## Commands

See [`.claude/COMMANDS.md`](.claude/COMMANDS.md) for the full list with gotchas.

| Command | Description |
|---|---|
| `bun run dev` | Start the web app + daemon for development |
| `bun run lint` | Biome lint + format check |
| `bun run lint:fix` | Auto-fix lint + format |
| `bun run test` | Tests |
| `bun run build` | Production build (daemon serves the SPA) |

## Project Structure

```
portyx/
├── .claude/          # AI working protocol, commands, conventions, design reference
├── apps/
│   ├── web/          # React + Vite SPA (the dashboard)
│   └── daemon/       # Bun + Hono always-on daemon (native I/O, config, weather)
├── packages/
│   └── shared/       # Types shared across web ↔ daemon (the API contract)
├── ops/              # launchd plists, Caddyfile, install scripts
├── PLAN.md           # Phased build plan with progress tracking
├── DECISIONS.md      # Architectural & product decisions and why
├── ARCHITECTURE.md   # System shape and data flow
├── STACK.md          # Technology choices and rationale
├── DESIGN.md         # Visual language and art direction
└── DEVOPS.md         # launchd agents, Caddy, the LLM gateway
```

## Tech Stack

See [`STACK.md`](STACK.md). In short: Bun · TypeScript · React + Vite + Tailwind + shadcn/ui · Hono · Biome · launchd on macOS · Rust `claude-code-proxy` + Caddy for the LLM gateway.

## License

Private. All rights reserved.
