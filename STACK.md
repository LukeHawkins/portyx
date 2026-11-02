# STACK.md — Technology Decisions

Quick reference for every technology choice and *why* it was made for Portyx. Add the reasoning whenever a choice changes.

---

## Runtime & Tooling

| Choice | Why | Alternatives considered |
|---|---|---|
| **Bun** (runtime, PM, test runner) | Fast, all-in-one. Native workspaces. Fast cold start matters for an always-on daemon. | Node + pnpm — heavier, slower, separate test runner |
| **Biome** (lint + format) | Single fast tool, zero config debates. | ESLint + Prettier — two tools, slower |
| **TypeScript** (strict) | Type safety is non-negotiable; the web↔daemon API contract lives in shared types. | Plain JS — no |

## Frontend (`apps/web`)

| Choice | Why | Alternatives considered |
|---|---|---|
| **React + Vite** | Fastest DX for a snappy SPA app-shell. No SSR — it's a local, behind-nothing page with zero SEO value. | Next.js — SSR complexity for zero benefit here |
| **Tailwind + shadcn/ui** | The bento/glass UI has heavy custom layout + glassmorphism; Tailwind earns its place here, and shadcn gives unstyled, owned, accessible primitives (Radix) we restyle to taste — slick without the generic component-kit look. We copy components in, so there's no runtime UI dependency to track. | Hand-rolled CSS — slower; a styled component kit — fights the custom look and reads as AI-generated |
| **Zustand** | Minimal client/UI state (theme, panel edit modes), tiny API. | Redux — overkill |
| **TanStack Query** | Server state from the daemon: caching, background refetch, mutations. Pairs with SSE for live pushes. | Manual fetch + state — reinvents caching/loading |
| **Lucide** (`lucide-react`) | Clean, consistent, tree-shakeable icons. | Heavier icon sets |
| **`@leeoniya/ufuzzy`** (fuzzy search) | The search bar ranks shortcuts and portyx history by fuzzy match with one-typo tolerance. uFuzzy is the fastest and best-ranking in its own 162k-item benchmark, has no dependencies, and adds about 8 KB minified. It is the only search dependency (SPIKE-2026-10-31.md section 2). | Fuse.js, FlexSearch, MiniSearch — slower or larger, and weaker ranking on short names; a hand-written substring match — no typo tolerance, no ranking |

## Daemon (`apps/daemon`)

| Choice | Why | Alternatives considered |
|---|---|---|
| **Hono on Bun** | Ultralight, Bun-native, TS-first (~14KB). Right size for a localhost API that must idle cheaply. | Express — heavier, not Bun-native |
| **Flat JSON store on disk** | The only state is pinned services, shortcuts, and settings — kilobytes. A JSON file is the leanest durable option and trivially editable/inspectable. | **Postgres/Docker** — absurd here (we're native macOS, not the Pi). **`bun:sqlite`** — the upgrade path if the data ever grows relational/concurrent |
| **`lucide-static` + `simple-icons`** (data files only) | The daemon is the icon authority: it reads each icon's raw `.svg` from these two packages (`icons/<name>.svg`) and serves it at `/api/icons/<set>/<name>.svg`, with `GET /api/icons/search` feeding the picker. `lucide-static` is the lightest sound Lucide source: 2,292 ready SVG files, no React, no barrel. `simple-icons` was already a dependency; it moves from the web app to the daemon, and only its `icons/*.svg` and `data/simple-icons.json` are read, never its 5.5 MB JS barrel. The browser bundles no icon catalog. | `lucide-react` data on the daemon: pulls React. Rendering `lucide` node data: needs a renderer and the `lucide` core package. Keeping `simple-icons` in the web bundle: a 5.5 MB chunk on every new tab |
| **macOS shell-outs** (`lsof`, `open`, `media-control`) | The native capabilities (listening-port discovery, launching apps, media state/control) are only reachable through OS tools. The daemon is the single place that touches them. `media-control` (not `nowplaying-cli`) reads Now Playing because macOS 15.4 added entitlement checks to the private MediaRemote framework that lock unentitled CLIs out — `media-control` reaches it via an entitled system binary, so `get` keeps working on 15.4+. | A native Swift helper — more power, far more build cost; revisit only if shell-outs prove insufficient. `nowplaying-cli` — broken on macOS 15.4+ |

## LLM gateway (separate always-on service)

| Choice | Why | Alternatives considered |
|---|---|---|
| **`i-am-logger/claude-code-proxy`** (Rust) | Wraps the Claude Code CLI (`claude --print` subprocess) behind a standard **OpenAI-compatible `/v1/chat/completions`** endpoint. Single static binary (~1K LOC, async Tokio), no runtime to maintain — ideal for always-on on modest hardware. Ships **real bearer-token auth** (the Node/Express equivalents don't), supports **per-request model selection** (opus/sonnet/haiku) and **SSE streaming**. | Node/Express proxies — no bearer auth, heavier footprint. Calling a metered API key — defeats the point of reusing the existing Claude Code subscription |
| **Caddy** in front | Terminates TLS and handles network exposure; the proxy itself stays bound to localhost. Every consumer (the dashboard included) treats the gateway as a shared drop-in OpenAI endpoint. | Nginx + manual certs — more manual; exposing the proxy directly — no TLS, weaker boundary |

> **Licence constraint:** `claude-code-proxy` is **CC BY-NC-SA 4.0** — non-commercial use only. Fine for internal/personal hosting; would need revisiting if it ever serves commercial workloads. The dashboard codebase itself does not inherit this licence (it only *talks to* the gateway over HTTP).

## External services

| Choice | Why | Alternatives considered |
|---|---|---|
| **Open-Meteo** (weather) | Genuinely free, **no API key**, current conditions + daily forecast (the forecast row in the design). Proxied through the daemon so no key/CORS concerns in the browser. | OpenWeatherMap / WeatherAPI — require keys and have free-tier limits |

## Infrastructure

| Choice | Why | Alternatives considered |
|---|---|---|
| **macOS `launchd` agents** | The daemon and gateway are about *this* Mac and must survive logout/reboot. `launchd` is the native always-on mechanism — no Docker, no extra runtime. | Docker on the Pi — can't reach this Mac's ports/media/apps; the headline features die. `nohup`/tmux — not durable across reboots |
| **Caddy** (local) | One-line reverse proxy + automatic TLS, fronting the LLM gateway for other devices on the network. | — |

## Explicitly NOT using

| Technology | Why not |
|---|---|
| **Docker / docker-compose** | This is a native macOS host project; the always-on services are launchd agents. Docker adds a layer for nothing and can't reach the host's media/ports/apps. |
| **Raspberry Pi / Cloudflare Tunnel auto-deploy** | The marquee features (port scan, Now Playing, app launch) are device-local to this Mac. The Pi pipeline doesn't apply. (The LLM gateway *could* be network-exposed via Caddy + the existing tunnel later.) |
| **PostgreSQL** | Kilobytes of config don't need a relational DB or a container. |
| **Auth on the dashboard** | The daemon binds to localhost only; there's no remote surface to protect. The LLM gateway has its own bearer auth. |
| **Next.js / SSR** | Local app-shell page, zero SEO value. |
| **Redux** | Zustand does it with a fraction of the boilerplate. |
| **A browser extension** | Safari blocks new-tab overrides; we use Safari's "New tabs open with: Homepage" pointed at the daemon instead. |
