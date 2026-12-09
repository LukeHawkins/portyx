# DEVOPS.md — Running Portyx

How Portyx is hosted and kept always-on. The target is **this Mac**, with the daemon and the LLM gateway running as **`launchd` agents** so they survive logout and reboot. There is **no Docker, no Pi, no CI auto-deploy** — see [`DECISIONS.md`](DECISIONS.md) for why.

## Hosts / processes

| Process | What | How it runs | Binds |
|---|---|---|---|
| **daemon** | `apps/daemon` (Bun/Hono), native I/O, config, weather, serves the built SPA | launchd user agent | `http://localhost:5050` |
| **claude-code-proxy** | Rust OpenAI-compatible gateway over Claude Code | launchd user agent | `http://localhost:8787` (localhost only) |
| **Caddy** (optional) | TLS + reverse proxy in front of the gateway, only for access from other devices | `brew services` | `:443` → proxy |

Ports are the convention in [`.claude/COMMANDS.md`](.claude/COMMANDS.md). The daemon serves the SPA and the API on the **same** port in production. That port is **5050** for the launchd install (the plist sets `DAEMON_PORT=5050`) and for the compiled binary. Only `bun run start` (production mode from source, no launchd) uses 37292. In dev, Vite runs on 37293 and proxies `/api` to the daemon on 37291. The browser never calls the gateway itself. The SPA calls the daemon proxy `/api/ai/v1/*`, which adds the token and forwards to the gateway (claude-code-proxy has no CORS), so no extra Vite proxy is needed.

## Prerequisites (one-time)

```bash
brew install media-control                  # media state/control (MediaRemote-entitled; works on macOS 15.4+)
# Optional, only to reach the gateway from other devices: brew install caddy
# Claude Code CLI must be installed and logged in (the proxy shells out to `claude`).
# Build the LLM gateway from source (Rust) — see "LLM gateway" below.
```

## launchd agents

Agents live in `~/Library/LaunchAgents/` as `eu.lukehawkins.portyx.*.plist` (`daemon` + `gateway`). The repo keeps **templates** under `ops/launchd/` and one installer at `ops/install.sh`. Templates carry placeholders the installer substitutes with this machine's values, so they stay machine-agnostic and committable: the daemon uses `__BIN__`, `__HOME__`, `__WALLPAPERS_DIR__` and `__PORTYX_BACKUP_DIR__`; the gateway uses `__WORKDIR__`, `__HOME__`, `__CLAUDE_DIR__`, `__CLAUDE_MODEL__`, and `__LLM_GATEWAY_TOKEN__` (the bearer token, read from `.env.local` and written only into the installed copy, `chmod 600`, never committed).

```bash
# Install / reload the daemon agent (build binary → install it → render plist → (re)load)
bash ops/install.sh

# Show what it would do, change nothing
bash ops/install.sh --dry-run

# Status / logs
launchctl list | grep portyx
tail -f ~/Library/Logs/portyx/daemon.log
```

`ops/install.sh` runs `bun run build:binary` and installs `dist/portyx` to `${PORTYX_BIN_DIR:-$HOME/.local/bin}/portyx`. It copies the file to a temp file in the same folder, sets mode 755, and renames it into place. A rename never changes the file that a running daemon has open. The installer prints the path. It prints a hint when that folder is not on your `PATH`. It then renders both plists into `~/Library/LaunchAgents/`, and (re)loads the agents, idempotent, safe to re-run after `git pull`. Both set `RunAtLoad` + `KeepAlive` (restart on crash) and log to `~/Library/Logs/portyx/`. The **daemon** plist runs `<bin> serve`. It sets `DAEMON_PORT=5050`, `WALLPAPERS_DIR`, `PORTYX_BACKUP_DIR` and a `PATH` with `/opt/homebrew/bin`. `WorkingDirectory` is `$HOME`. The binary embeds the SPA and runs in production mode, so the plist sets no `NODE_ENV` and no `PORTYX_WEB_DIST`. The plist has no `ProcessType`, so the new tab stays fast. The **gateway** plist runs `ops/bin/claude-code-proxy` with `HOST=127.0.0.1`, `PORT=8787`, `CLAUDE_MODEL`, and `PROXY_API_KEY`; it is **skipped with a hint** (the daemon still installs) if the binary is unbuilt, `claude` isn't on `PATH`, or `LLM_GATEWAY_TOKEN` is unset.

### Uninstall

`bash ops/uninstall.sh` stops and removes the 2 portyx launchd agents, by their exact labels (`eu.lukehawkins.portyx.daemon` and `eu.lukehawkins.portyx.gateway`), and their plists. No other agent is touched. It removes the installed binary, but only when `<bin> version` prints a line that starts with `portyx `. It removes `ops/bin`, `ops/.gateway-src`, `~/Library/Logs/portyx` and `~/Library/Caches/portyx`. It lists every path first. `--dry-run` changes nothing. `--purge` also deletes the data folders (`~/Library/Application Support/portyx`, `~/.config/portyx`), but only after you type `yes`. It never touches the backup folder.

## Reminders permission (to-do sync)

The to-do list syncs through the macOS **Reminders** app — the daemon shells out to `osascript` (DECISIONS.md), and Reminders carries to-dos to iPhone over iCloud. The first time the daemon scripts Reminders, macOS shows a **one-time Automation consent prompt** ("…wants to control Reminders"). Because the daemon runs as a **LaunchAgent in your GUI session**, it can present that prompt — approve it once. The grant is per-executable (the installed `portyx` binary). It stays across restarts. A rebuild replaces the binary, so macOS can ask again after an update.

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

> **Point the always-on tab at the prod launchd daemon, not the Vite dev server.** The new-tab page is open all day, so it must be the production build (minified, React *production* mode, no HMR socket, no file-watch). Running the dev stack (`bun dev`: Vite on 37293 + `bun --watch` daemon on 37291) as your daily dashboard is a perf anti-pattern, React dev mode alone roughly doubles render cost, on top of HMR + watch overhead. Dev is for development; the launchd agent (5050) is what your new tab should load. (Diagnosing: the daemon shows as a `portyx` process and the tab as a WebKit *content* process named by its URL, both should be near-idle; if "slow laptop" symptoms appear, check for unrelated fleet/MDM agents first.)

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
- **Caddy (optional)** (`ops/Caddyfile`) terminates TLS and reverse-proxies a hostname → `localhost:8787` so other devices reach it as a normal OpenAI endpoint. Only needed for LAN/remote access. On this Mac the daemon proxy calls `http://127.0.0.1:8787` directly, so nothing depends on Caddy. Edit the site address, then `caddy validate --config ops/Caddyfile` and `caddy reload --config ops/Caddyfile`.
- **Network exposure (optional, later):** a tunnel or reverse proxy could front Caddy to reach the gateway off-LAN. Not required for the MVP; keep it localhost/LAN until needed. The AI bearer token is already server-side (daemon proxy), so it never ships in the browser bundle.

## Environment variables

- **File**: `.env.local` (dev) — never committed. Template: `.env.example` (keep in sync when adding a var).
- The web build reads no `VITE_*` variable today. (If you add one: Vite inlines it at `vite build`, so a change needs a rebuild, and it is read from the repo-root `.env.local` through `envDir` in `apps/web/vite.config.ts`.) The AI assistant needs no build-time variable: set `LLM_GATEWAY_TOKEN` in `.env.local` and run `ops/install.sh`, which stores it for the daemon.
- `PORTYX_BACKUP_DIR` (optional, daemon): absolute folder for automatic config backups (`config-<timestamp>.json`, newest 20 kept). Used only when `settings.backupDir` is not set in the app. Unset and no setting means the default folder `<data dir>/backups` (backup is on by default). See [CONFIG-BACKUP.md](CONFIG-BACKUP.md).
- `PORTYX_DISABLE_REMINDERS=1` (optional, daemon): the daemon never calls Apple Reminders (no poll, no `osascript`). To-dos use only the local `todos.json`. Set it on preview or test daemons that share the Mac with the real one. **Also give that daemon its own `PORTYX_CONFIG_DIR`**: new to-dos made while it runs stay `pending` (never synced), and a normal daemon on the same `todos.json` would later push them to Reminders.
- `DAEMON_PORT` (optional, daemon): the port to bind. The launchd plist sets 5050. Without it, the daemon uses 37292 in production mode and 37291 in dev.
- `PORTYX_CACHE_DIR` (optional, daemon): the folder for the favicon and title cache and the wallpaper copies. Default `~/Library/Caches/portyx`. Tests and previews set their own.
- `PORTYX_CONFIG_DIR` (optional, daemon): folder for `config.json` and `todos.json`. Default `~/Library/Application Support/portyx`.
- `PORTYX_RICE_DIR` (optional, daemon): the rice folder. It holds `theme.css`, which the daemon serves at `/api/theme.css` and watches for live reload. Default `~/.config/portyx/`. The daemon never creates it. A missing folder or file means no theme. A preview or test daemon should set its own folder. The daemon also watches `config.json` in `PORTYX_CONFIG_DIR` and reloads valid outside edits.
- `ops/install.sh` copies `PORTYX_BACKUP_DIR` (from the environment, else `.env.local`) into the daemon plist, like `WALLPAPERS_DIR`.
- `WALLPAPERS_DIR` is now only a fallback. The folder the user picks in Settings (`settings.wallpapersDir`) wins; the env var applies only while that setting is empty. portyx ships no wallpaper images, so with neither set the background is a gradient. Changing the folder in Settings needs no restart or reinstall.
- After changing an agent's env, reload it: `launchctl kickstart -k gui/$(id -u)/eu.lukehawkins.portyx.daemon` (or `.gateway`). Changing `LLM_GATEWAY_TOKEN`/`CLAUDE_MODEL` means re-running `bash ops/install.sh` so the rendered gateway plist picks up the new value.
- `PORTYX_WIDGETS` (optional, daemon): `off`, `0` or `false` (any case) turns off all user widgets, for managed Macs. The daemon then compiles and serves no widget. `GET /api/widgets` answers an empty list with `disabledBy: "PORTYX_WIDGETS"`. `/widgets/<id>/frame` answers 404. No widget watcher starts. Settings > Widgets shows one line and no switches. `portyx check` says widgets are off and exits 0. `portyx doctor` lists the state. Read once at daemon start, so restart the daemon after a change. Terminal: `PORTYX_WIDGETS=off portyx serve`. The formula sets only `PATH` in its `service do` block, and `brew services` has no env option, so do not edit the formula. For the Homebrew service, use a launchd override: run `launchctl setenv PORTYX_WIDGETS off`, then `brew services restart portyx`. That setting lasts until logout or reboot. For a permanent setting, add `PORTYX_WIDGETS` = `off` under `EnvironmentVariables` in a launchd plist (an MDM profile or your own LaunchAgent) that runs `portyx serve`. For the source install, add the key to `~/Library/LaunchAgents/eu.lukehawkins.portyx.daemon.plist`, then run the `launchctl kickstart` command below. Check with `portyx doctor`.

## Observability

```bash
tail -f ~/Library/Logs/portyx/daemon.log
tail -f ~/Library/Logs/portyx/gateway.log
launchctl print gui/$(id -u)/eu.lukehawkins.portyx.daemon | head -40   # state, last exit
lsof -iTCP -sTCP:LISTEN -P -n | grep -E '5050|8787'                            # are they up?
```

## Compiled binary and Homebrew (distribution)

The decided distribution (SPIKE-2026-10-31 section 3, `DECISIONS.md`): a Homebrew formula in the owner's tap installs one signed arm64 binary, run by `brew services`. No Bun is needed at runtime. Intel is out of scope. The launchd source install above now runs the same compiled binary.

### Build the binary

```bash
bun run build:binary                       # → dist/portyx (about 62 MB, 25 MB gzipped)
PORTYX_VERSION=1.2.3 bun run build:binary  # bake a release version (default: root package.json)
```

`ops/build-binary.ts` does 3 steps:
1. It builds the SPA. The web build reads no AI token (the daemon holds it), so no token lands in a binary. It passes `PORTYX_VERSION`, so the version in the UI matches `portyx version`.
2. It writes `dist/.binary-src/spa-manifest.ts` (every file in `apps/web/dist`, imported `with { type: "file" }`) and `dist/.binary-src/entry.ts`. The entry calls `registerBuild()` (`apps/daemon/src/build-info.ts`) with the version, the commit and the manifest, then runs the CLI.
3. It runs `bun build --compile --production --no-compile-autoload-dotenv --no-compile-autoload-bunfig --target=bun-darwin-arm64` and removes any `*.bun-build` temp files.

How the binary serves the SPA (`apps/daemon/src/app.ts`):
- `PORTYX_WEB_DIST` set: serve that folder from disk (dev, or a binary pointed at a local build). The launchd install does not set it.
- Else, inside the binary: serve the embedded files (`embedded-spa.ts`), with the same `compress()` and immutable `/assets/*` cache header. A missing `/assets/*` file is a 404 in both modes, so an old tab after an upgrade never caches `index.html` as an asset.
- Else (source run): `apps/web/dist` next to the source. `import.meta.dir` is `/$bunfs/root` inside the binary, so this fallback is source-only.

`--production` fixes `NODE_ENV=production` at build time. The binary always runs the production rules.

Smoke test (never on 5050, 5051 or 8787):

```bash
D=$(mktemp -d)
PORTYX_CONFIG_DIR=$D/cfg PORTYX_CACHE_DIR=$D/cache PORTYX_RICE_DIR=$D/rice PORTYX_DISABLE_REMINDERS=1 \
  dist/portyx serve --port 5096 &
curl -s http://127.0.0.1:5096/api/health ; kill %1
```

### CLI (same binary)

| Command | What it does |
|---|---|
| `portyx` / `portyx serve [--port N]` | Runs the daemon and the dashboard. Port: `--port`, else `DAEMON_PORT`, else **5050** (the same port as the launchd install, so the Safari homepage does not change). `bun run start` from source keeps its 37292 default |
| `portyx version` | Prints `portyx <version> (<commit>)`. A source run prints `portyx dev` |
| `portyx doctor [--port N]` | Read-only checks: `media-control` on `PATH`, the data folder (`PORTYX_CONFIG_DIR`), the rice folder (`PORTYX_RICE_DIR`, default `~/.config/portyx`), whether portyx answers on the port, and the Safari homepage (`ok` only when the Safari `HomePage` preference equals the portyx URL). Exit 1 when a check fails |
| `portyx update [--yes]` | Prints `brew update && brew upgrade portyx && brew services restart portyx`. In a terminal it asks first. Without a terminal it runs only with `--yes`. It refuses when the binary is not in a Homebrew Cellar |

Code: `apps/daemon/src/cli/` (one file per command, co-located tests). `serve` imports the daemon lazily, so the other commands start no engines.

### Formula and release

- Formula: `packaging/homebrew/portyx.rb`. It installs `bin/portyx`, depends on `media-control` and `arch: :arm64`, and has a `service do` block (`portyx serve`, `keep_alive`, logs in `$(brew --prefix)/var/log/portyx.log`, `PATH` from `std_service_path_env`). The `url` points to the GitHub release tarball. The `sha256` is a placeholder. `ops/update-formula.ts` fills in the `url` and `sha256` for each release. The formula goes in the tap repo `LukeHawkins/homebrew-tap` (`Formula/portyx.rb`).
- CI: `.github/workflows/ci.yml` runs the typecheck and the tests on every push to `main` and every pull request, on `macos-15-intel` (GitHub's arm64 Mac runners often had no capacity; the tests do not need arm64).
- Release: `.github/workflows/release.yml` runs only on a `v*` tag. It has 2 jobs. Every action is pinned to a commit SHA, and the workflow default permission is none. Job `build` runs on `macos-15` with read-only permission. It runs typecheck and tests, builds with `PORTYX_VERSION` from the tag, and signs. With the secrets `MACOS_CERT_P12_BASE64`, `MACOS_CERT_PASSWORD` and `MACOS_SIGN_IDENTITY` it signs with that identity (hardened runtime, `packaging/macos/entitlements.plist`). Without them it signs ad-hoc. Then it smoke-tests the binary, creates `portyx-<version>-darwin-arm64.tar.gz`, prints the `url` and `sha256` for the formula in the job summary, and uploads the tarball as an artifact. Job `release` runs on `ubuntu-latest` with `contents: write`, downloads that artifact and attaches it to the GitHub release. The version is 0.1.2 in the root `package.json`.
- Release steps: see "Release" below.
- Brew service port or data folder for a preview (for example the cutover test on `:5051`): set `DAEMON_PORT` and `PORTYX_CONFIG_DIR` in the service environment. Do not edit the formula.

### README note: Install with Homebrew (coming)

For the README team. Paste when the first release and the tap exist:

```bash
brew install lukehawkins/tap/portyx
brew services start portyx
portyx doctor
```

Then set Safari > Settings > General > Homepage to `http://localhost:5050`. Apple silicon only. Customisation lives in `~/.config/portyx/`. Private data stays in `~/Library/Application Support/portyx/`. Update with `portyx update`.

## Release

Steps for the owner. The first release is `v0.1.0`.

One-time setup: add the repo secret `HOMEBREW_TAP_TOKEN` in the portyx repo settings. Use a fine-grained token with Contents read and write on `LukeHawkins/homebrew-tap` only. The turbofig token works if it has that scope.

1. Make the repo `LukeHawkins/portyx` public on GitHub. The formula downloads the release asset without a login.
2. The public tap `LukeHawkins/homebrew-tap` already exists (it holds turbofig). Clone it next to the portyx repo: `cd ~/Development && git clone git@github.com:LukeHawkins/homebrew-tap.git`. Step 5 writes to `../homebrew-tap`.
3. Commit and push everything first, so the tag holds the README and docs you want on the release page. Then push the tag: `git tag v0.1.0 && git push origin v0.1.0`. The tag sets the version; the workflow stops if it does not match `version` in the root `package.json`.
4. Wait for the `release` workflow in GitHub Actions. It builds, signs ad-hoc, smoke-tests and attaches `portyx-0.1.0-darwin-arm64.tar.gz` to the release. Check that the release page shows the file.
5. The `publish-formula` job runs after the release is published. It renders the formula from the exact tarball the workflow built, writes only `Formula/portyx.rb` in `LukeHawkins/homebrew-tap`, commits "portyx 0.1.0" and pushes. It skips with a notice if the secret from the one-time setup is not set. The release still succeeds.
6. Check that the tap shows the new commit. If the job skipped, use the manual fallback below.
7. On a clean Apple silicon Mac, run `brew install lukehawkins/tap/portyx` and `brew services start portyx`. Open `http://localhost:5050`. Run `portyx doctor`.

For a later release, change the version in the root `package.json`, commit, push the matching tag, and repeat steps 4 to 6. Then run `portyx update` on the test Mac, the way users upgrade.

Manual fallback for steps 5 and 6, when the secret is not set:

1. In the portyx repo, run `bun ops/update-formula.ts v0.1.0 --out ../homebrew-tap/Formula/portyx.rb`. The script downloads the asset and writes the formula with the new `url` and `sha256`. It does not overwrite a file unless you add `--force`. Add `--force` for a later release.
2. In the tap repo, commit `Formula/portyx.rb` and push.

An ad-hoc signature has no Developer ID. A Homebrew download has no quarantine flag, so macOS runs the binary. To sign with a Developer ID, set the 3 secrets `MACOS_CERT_P12_BASE64`, `MACOS_CERT_PASSWORD` and `MACOS_SIGN_IDENTITY` in the repo settings.

## Migration log

- _Record host changes, domain/tunnel moves, and other one-time infra events here with dates._
