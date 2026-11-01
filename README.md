<!-- LOGO -->

# portyx

**A calm, beautiful new-tab page for your Mac that also shows what is running on it.**

portyx turns the Safari new tab into a frosted-glass dashboard: shortcuts and apps, Now Playing, weather, to-dos, and the local web servers you run (if you are a developer). It runs only on your Mac, with no account, no cloud and no tracking. It is free and open source (MIT). You make it yours in Settings, or by asking your AI coding agent to change the code.

![The portyx dashboard in the dark theme with the aurora gradient](docs/screenshots/hero-dark-aurora.png)

> **Early developer preview. Install needs Terminal once. After that, everything is in Settings.**
> - **No Terminal?** There is no app to download yet. Ask a developer friend: they need about 10 minutes, then you change 3 Safari settings in 1 minute. Send them this: *"Please install portyx on my Mac by following the Install section of its README: https://github.com/OWNER/portyx"*. A one-command Homebrew install is planned. To hear when it ships, click **Watch** at the top of this page, then **Custom**, then **Releases**.
> - **Terminal is fine?** Paste one block of commands. See [Install](#install).
> - **What it costs your Mac:** 1 login item (a program macOS starts when you log in) and about 50 MB of memory. It is a web page that a small helper on your Mac serves to Safari, not a native app.
>
> Not a developer? Skip the "Service monitor" and anything about servers.

## What you get

- **Shortcuts.** Open a website or launch a Mac app with one click. Website shortcuts get their icon and title on their own.
- **Quick Launch.** Pin your most-used shortcuts to a row of icons.
- **Search.** Type to find a shortcut, even with typos. Press Enter to open it, a web address, or a Google search. portyx can remember what you open through it. That history stays on your Mac, and you can turn it off.
- **Now Playing.** The song that plays on your Mac, with artwork, and play, pause and skip.
- **To-dos.** A short list that syncs with Apple Reminders, so it also shows on your iPhone.
- **Weather and clock.** Weather from Open-Meteo. No API key needed.
- **Service monitor (for developers).** See every web server that runs on your Mac (`localhost:3000`, `:5173` and so on), and whether it is up or down. Pin the ones you care about.
- **Your look.** 6 gradients (midnight, dusk, aurora, ember, slate, mist), any plain colour, or a folder of your own images. Light or dark theme and an accent colour. All in Settings, no code.
- **Automatic backup.** Pick a folder, for example in iCloud Drive. portyx saves a copy of your setup after each change.
- **Optional AI.** An AI assistant and a meeting-notes tool, if you connect an AI endpoint. See [AI features](#ai-features-optional).
- **Keyboard and accessibility.** You can reach every control with the Tab key, and you choose which areas come first. Dialogs are native: they hold the focus, close with Escape and return the focus when they close. portyx honours your Mac's reduced motion and reduced transparency settings. The light theme keeps muted text at a contrast of 7:1 or better.

### What it looks like

A grid of rounded glass tiles floats over a soft gradient. A large clock and a search bar sit at the centre. The tiles around them hold your shortcuts, the song that plays, the weather, your to-dos and your local servers. Dark is the default look, and a light theme is one click away.

![The portyx dashboard in the light theme](docs/screenshots/dashboard-light.png)

### Why not a start-page extension, or Raycast?

- **Start-page extensions** (such as Bonjourr, Tabliss or Momentum) live inside the browser. They cannot see your Mac. portyx can show which servers are up, what plays, and your Reminders, and it can open Mac apps.
- **Raycast waits for a hotkey.** portyx is already there in every new tab and window. You see which dev servers are up, what plays and what is on your list, with no keystroke.
- **Self-hosted dashboards** (such as Homepage, Glance, Dashy or Homarr) run on a server, often in Docker, and watch a home lab. portyx runs on your Mac and watches your Mac: its ports, its music, its Reminders.
- **The trade-off:** portyx is a localhost web page, not a native app. It has no global hotkey and no menu bar icon, and it needs a small helper running in the background. It works next to Raycast, not instead of it.

## Install

You need macOS, Terminal and Homebrew.
- **Terminal** is the Mac app for typed commands. Open it from Applications > Utilities > Terminal.
- **Homebrew** installs developer tools. Run `brew --version` to check for it. If you see "command not found", install it with the command on https://brew.sh:

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

### 1. Paste this block into Terminal

<!-- REPO URL: replace OWNER below before publishing -->
```bash
brew install oven-sh/bun/bun media-control      # Bun runs portyx. media-control reads Now Playing.
git clone https://github.com/OWNER/portyx.git    # download the code into a "portyx" folder
cd portyx                                         # go into that folder
bun install                                       # download the parts portyx needs
bash ops/install.sh                               # build portyx and start it
sleep 3 && curl -s -o /dev/null -w '%{http_code}\n' http://localhost:5050/   # prints 200 when it runs (000 means not running yet: see Troubleshooting)
```

- If macOS asks to install developer tools when you run `git`, click **Install**, wait, then paste the block again.
- `ops/install.sh` asks no questions, and you can run it again at any time. When it works, it prints a line with a check mark and `serving http://localhost:5050`. It is about 110 lines of shell, so you can read it first.
- `oven-sh/bun` is the official Homebrew tap from the Bun team. Bun is also available from https://bun.sh.
- The block downloads from Homebrew, GitHub and the npm registry (`bun install`). The build itself runs on your Mac. There are no tagged releases yet. To pin a version, run `git checkout <commit>` before `bun install`.

What the script writes on your Mac:
- 1 file in `~/Library/LaunchAgents/` that tells macOS to start portyx at login and restart it if it stops. A second one appears only if you set up the Claude Code gateway.
- Logs in `~/Library/Logs/portyx/`.
- The built dashboard, inside the `portyx` folder.

### 2. Make it your Safari new tab (you do this by hand)

1. Open Safari, then **Settings**, then **General**.
2. Set **Homepage** to `http://localhost:5050`.
3. Set **New windows open with** to **Homepage**.
4. Set **New tabs open with** to **Homepage**.
5. Press ⌘T. You see portyx.

Other browsers (Chrome, Arc, Firefox): set `http://localhost:5050` as the start page. To use it as the new tab, most of them need an extension. Those steps are not written yet.

### 3. Allow Reminders (once, by hand)

The first time portyx syncs your to-dos, macOS asks if it can control Reminders. Click **OK**. If you say no, the to-do list still works on your Mac. It only does not sync to Reminders.

### Ask someone to install it

Forward this note to a developer friend, or paste it into an AI coding agent such as Claude Code:

```text
Please install portyx on my Mac: https://github.com/OWNER/portyx
Follow the "Install" section of its README. It takes about 10 minutes.
Then set my Safari homepage to http://localhost:5050.
```

### Update

```bash
cd portyx && git pull && bash ops/install.sh
```

### Uninstall

```bash
for f in ~/Library/LaunchAgents/*.portyx.*.plist; do                     # each portyx file (daemon, and gateway if you set it up)
  launchctl bootout gui/$(id -u) "$f"                                     # stop it
  rm "$f"                                                                 # remove it from login
done
rm -rf ~/Library/Logs/portyx ~/Library/Caches/portyx                      # remove logs and cache
launchctl list | grep portyx                                              # prints nothing when it is gone
```

The `*.portyx.*.plist` pattern matches only portyx's own files. To see them first, run `ls ~/Library/LaunchAgents/ | grep portyx`.

Then:
1. Delete the `portyx` folder. This also deletes `.env.local`, if you made one.
2. To delete your data too, delete `~/Library/Application Support/portyx/` and your backup folder.
3. To remove the Reminders permission, open System Settings, then Privacy & Security, then Automation.
4. Set your Safari homepage back.
5. Optional: `brew uninstall bun media-control`.

## Using it

- **Add a shortcut:** in the shortcuts tile, add a website address or pick a Mac app.
- **Pin to Quick Launch:** on a shortcut, choose "Pin to quick launch".
- **Pin a server:** the services tile lists the servers it finds. Pin the ones you want to keep, even when they are down.
- **Search:** start typing, then press Enter.

  ![Search with a typo match and a history row](docs/screenshots/search-fuzzy.png)

- **Keyboard:** the Tab key moves the focus through every control on the page. By default it visits the search bar, then Quick Launch, then your shortcuts, then everything else in page order. This is the "Tab order". It is about the keyboard, not about the tile layout or browser tabs. Change it in Settings > Keyboard.

![Settings, Keyboard section: the Tab order](docs/screenshots/keyboard-order.png)

### Make it yours in Settings (no code)

Open **Settings** from the controls on the dashboard. Every change shows at once, with no restart, and you never need Terminal for it.

- **Background:** a gradient, a plain colour, or a folder of your own images. portyx ships no images.

  ![Settings, Background section with the gradient presets](docs/screenshots/settings-background.png)

- **Look:** light or dark theme, accent colour, overlay dimming, clock sweep, and icon labels on or off.
- **Your name** for the greeting, and your **weather location**.
- **Keyboard:** choose which areas the Tab key visits first, and in which order.
- **Search:** turn search history on or off.
- **Backup:** choose the backup folder, export and import.

Settings has the 6 gradient presets, but no gradient editor and no font choice. For your own gradient colours or fonts, change the theme variables (see [Theming and dotfiles today](#theming-and-dotfiles-today)).

### Change settings from Terminal (or let an agent do it)

The same settings take a JSON request to the daemon. The change shows at once in every open tab, with no rebuild.

```bash
# Tab order: areas are search, quick-launch, shortcuts, services, todos, now-playing, weather, controls
curl -X PATCH http://localhost:5050/api/config -H 'Content-Type: application/json' \
  -d '{"tabPriority":["todos","search","shortcuts"]}'

# Background, gradient: midnight, dusk, aurora, ember, slate or mist
curl -X PATCH http://localhost:5050/api/config -H 'Content-Type: application/json' \
  -d '{"background":{"mode":"gradient","gradient":"aurora"}}'

# Background, plain colour
curl -X PATCH http://localhost:5050/api/config -H 'Content-Type: application/json' \
  -d '{"background":{"mode":"color","color":"#1e293b"}}'

# Background, your images: the folder (absolute path), the mode, and one file name in that folder.
# List the valid file names with: curl -s http://localhost:5050/api/wallpapers
curl -X PATCH http://localhost:5050/api/config -H 'Content-Type: application/json' \
  -d '{"wallpapersDir":"/Users/you/Pictures/Wallpapers","background":{"mode":"image"},"wallpaper":"beach.jpg"}'

# Check the result
curl -s http://localhost:5050/api/config
```

Only the keys you send change. `tabPriority` replaces the whole list, and the areas you leave out follow in page order. `background` changes only the fields you send. A good request returns the full new config and is saved to `config.json`, so it survives a restart. A bad request returns an error and changes nothing.

## How it works

A web page cannot see your servers, read the music player or open apps. So portyx runs a small background helper on your Mac, called the daemon. macOS starts it at login. The daemon serves the dashboard at `http://localhost:5050` and pushes live changes to the page (Server-Sent Events).

- **Servers:** every 5 seconds it lists open ports with the macOS `lsof` tool, then opens and closes a TCP connection to each one. It sends one HTTP request per new port, once, to read the page title and icon.
- **Now Playing:** `media-control` reports each change, so there is no polling.
- **Reminders:** it checks every 60 seconds for changes made on your iPhone.
- **Weather:** every 15 minutes.

When no portyx tab is visible, all checks except the weather stop. You can change the server and weather intervals in Settings. In a test on an Apple silicon Mac, the daemon used about 50 MB of memory.

## Customise it with AI

To change more than Settings allows, ask an AI coding agent to change the code. The repository holds instructions for agents:

- [`CLAUDE.md`](CLAUDE.md) and the [`.claude/`](.claude/) folder: the project rules, the commands, the code conventions, the test guide and the design guides. Claude Code reads them on its own.
- [`AGENTS.md`](AGENTS.md): a short entry point for Codex, Cursor, Copilot and Gemini. It points to the same rules and lists every file a new tile touches.

A tile is one box on the dashboard. Some docs also call it a widget.

To make a change:

1. Open the `portyx` folder in your AI agent. In Terminal: `cd portyx`, then start the agent (for example `claude`).
2. Ask for the change. For example: "Add a tile that shows the Bitcoin price."
3. The agent adds the tile and its tests, then runs `bun run typecheck` and `bun run test`.
4. To watch changes as they happen, run `bun run dev` and open `http://localhost:37293`. The page reloads on each save. This starts a second daemon on port 37291. Your live new tab on port 5050 keeps running. Both use the same data folder and Reminders list, unless you start dev with `PORTYX_CONFIG_DIR=/tmp/portyx-dev PORTYX_DISABLE_REMINDERS=1 bun run dev`.
5. When you are happy, run `bash ops/install.sh` to put the change in your new tab.

**Do updates break my changes?** Not if you commit them. Commit each change in git, and update with `git pull --rebase`. If an update changes the same lines, git stops and asks you (or your agent) to choose. The files most likely to clash are `apps/web/src/components/dashboard.tsx` (where tiles are placed) and `apps/web/src/index.css` (the theme). There are no versioned releases yet, so any update can change any file.

### Theming and dotfiles today

- **Theme variables** live in `apps/web/src/index.css`: colours (`--background`, `--foreground`, `--accent`, `--muted` and more), glass (`--glass-fill`, `--glass-blur`, `--glass-border`, `--glass-highlight`), shape (`--radius`), spacing (`--space-bento`, `--space-page`) and fonts (`--font-sans`, `--font-display`, `--font-mono`). Edit them, or ask your agent to. There is no separate override file yet.
- **Settings as a file:** "Export config" saves your settings, shortcuts and pinned servers as one JSON file. Keep it in your dotfiles and import it on a new Mac. It holds your shortcuts, so keep private links out of a public repository.
- **No live reload of `config.json`.** The daemon keeps the config in memory and writes the file with an atomic rename. A hand edit while it runs is lost, and a symlink is replaced by a plain file. Use Settings, "Import config", or the requests above.

**Planned, not built yet:** a personal folder at `~/.config/portyx/` that updates never touch. It will hold your own widgets, a layout file and a `theme.css`, as files you can keep in your dotfiles, with its own `AGENTS.md` and `CLAUDE.md`. Planned commands `portyx widget new` and `portyx check` will create a widget and test it.

## AI features (optional)

portyx works fully without AI. The AI assistant and the meeting-notes tool need an endpoint that speaks the OpenAI chat API, for example Ollama, LM Studio, OpenAI, or the Claude Code gateway below.

1. In **Settings > Advanced > AI backend**, set your endpoint's address and paste your endpoint's key. The daemon stores the key and the browser never sees it.
2. For the Claude Code gateway, set `LLM_GATEWAY_TOKEN` in `.env.local`. Run `bash ops/install.sh`. It writes the daemon token file once.
3. Check that the address in **Settings** matches your endpoint.
4. Add a shortcut of the "utility" kind and pick "AI Assistant" or "Meeting Notes".

**Known weakness:** the key is stored in the built dashboard code. The daemon serves that code only on `localhost`, but any program on your Mac can read it. Use a local endpoint (such as Ollama), or a key with a spending limit. Moving the key into the daemon is planned.

**Claude Code gateway (opt-in).** portyx can use [`claude-code-proxy`](https://github.com/i-am-logger/claude-code-proxy), so the AI tools run on your Claude Code login. The installer does not install it. You build it from source with `bash ops/build-gateway.sh` (needs Rust and a logged-in Claude Code). Its license is CC BY-NC-SA 4.0 (non-commercial). Steps: [`DEVOPS.md`](DEVOPS.md).

## Privacy and security

### What leaves your Mac

- Weather requests to Open-Meteo.
- One location lookup by IP address to `ip-api.com` at first start, over plain HTTP. It stops once a location is set. You cannot turn off this first lookup today.
- One request to each website you add as a shortcut, to get its icon and title. It follows a limited number of redirects. It does not block private network addresses, so a shortcut to a device on your network is fetched too.
- AI requests, only to the endpoint you choose.

Nothing else. portyx has no account, no analytics and no telemetry. It does not read your Safari history or bookmarks.

### How the daemon protects itself

- It listens on `127.0.0.1` only. Other devices on your network cannot reach it.
- **Host check (all requests, reads too):** the `Host` header must be `localhost`, `127.0.0.1` or `[::1]`. This blocks DNS-rebinding attacks.
- **Origin check (POST, PUT, PATCH, DELETE):** when a request carries an `Origin` header, it must be the daemon's own address. So a website you visit cannot change your setup or launch apps. A request with no `Origin` header (curl, your own scripts) passes. Reads (GET) have no Origin check: the Host check and the browser's CORS rules stop other websites from reading the replies.
- **One guard for everything:** the Host, Origin and JSON checks run on every `/api` route, including the live event stream.
- **Wallpaper files:** the daemon serves only image files directly inside the folder you chose. A name with a path in it is refused, and a symlink must point inside that folder.
- **JSON only:** every change must be `application/json`. A plain web form cannot send that.
- **Input checks:** a shortcut opens only `http` and `https` addresses or an app name, through `open` with a fixed argument list and no shell. Reminders text goes to `osascript` as data, never as code.
- **No password.** Programs that already run on your Mac as you can call it, like any local tool.
- **No CORS in production:** the daemon sends no CORS header to any other origin, so a page on another port cannot read your config, to-dos or search history.

### Permissions it asks for

- **Automation for Reminders**, to sync to-dos. Optional. macOS gives the grant to `bun`, so it also covers other scripts you run with the same `bun`. After a Bun update, macOS can ask again.
- A folder dialog, when you click "Choose…" in Settings.

It needs no Full Disk Access, no Accessibility access and no admin password. To report a security problem, see [`SECURITY.md`](SECURITY.md).

### Where your data lives and how to move it to a new Mac

| Data | Location |
|---|---|
| Shortcuts, pinned services, settings | `~/Library/Application Support/portyx/config.json` (or `PORTYX_CONFIG_DIR`) |
| To-dos | `todos.json` in the same folder (also synced to Apple Reminders) |
| Search history | `history.json` in the same folder (deleted when you turn history off) |
| Icon and title cache | `~/Library/Caches/portyx/` (rebuilt on its own) |

A general Mac backup often skips `Application Support`, so portyx has its own backup:

- **Export:** in Settings, "Export config" saves one JSON file. "Import config" loads it. The file holds no secrets.
- **Automatic backup:** pick a backup folder in Settings (a synced folder such as iCloud Drive is best). Or set `PORTYX_BACKUP_DIR` in `.env.local` before you run `ops/install.sh`. The daemon then saves a timestamped copy after each change and keeps the newest 20.
- **New Mac:** install portyx, set the same backup folder, and open the app. A fresh config offers "Restore from backup". Or use "Import config" with an exported file.

## Requirements and limits

- **macOS only.** portyx uses macOS tools to read ports, music and Reminders. It does not run on Windows or Linux. It is built on current macOS. Older versions are not tested.
- **Homebrew, git and Bun** to install and run it.
- **`media-control`** (Homebrew) powers Now Playing. Without it, the rest still works.
- **Safari** is the documented browser.
- **Early developer preview.** About 70 test files cover the daemon and the dashboard (`bun run test`). There is no CI and no release yet. Expect rough edges.

## Troubleshooting

| Problem | Fix |
|---|---|
| The new tab shows a Safari error page | Run `curl -s -o /dev/null -w '%{http_code}\n' http://localhost:5050/`. No `200` means portyx is not running: run `bash ops/install.sh` again. |
| `brew: command not found` | Install Homebrew from https://brew.sh |
| `git` asks to install developer tools | Click Install, wait, then run the block again. |
| `bun: command not found` | Run `brew install oven-sh/bun/bun`. If you used the bun.sh installer, open a new Terminal window. |
| `bun install` fails | Check your internet connection, then run it again. |
| `ops/install.sh` stops with an error | Make sure you are in the `portyx` folder and ran `bun install`. Then run the script again and read the last lines it prints. |
| `Permission denied` | Run the script with `bash`, as shown: `bash ops/install.sh`. Do not use `sudo`. |
| Port 5050 is already in use | Run `lsof -nP -iTCP:5050 -sTCP:LISTEN` to see which app uses it, and quit that app. |
| You want to see what went wrong | Read the log: `tail -f ~/Library/Logs/portyx/daemon.log` |
| To-dos do not reach Reminders | System Settings, then Privacy & Security, then Automation: allow Reminders for `bun`. |
| Now Playing is empty | Run `brew install media-control`. |
| The AI tools say "unauthorised" | Paste the key again in **Settings > Advanced > AI backend**. |
| You set `WALLPAPERS_DIR` and see no images | The folder does not exist. Remove the line from `.env.local`, or pick a folder in Settings > Background. |

## For contributors

- Commands: [`.claude/COMMANDS.md`](.claude/COMMANDS.md). Development mode: `bun run dev`, then open `http://localhost:37293`.
- How it is built: [`ARCHITECTURE.md`](ARCHITECTURE.md), [`STACK.md`](STACK.md), [`DESIGN.md`](DESIGN.md).
- Running it always-on: [`DEVOPS.md`](DEVOPS.md).
- Roadmap: [`PLAN.md`](PLAN.md). Decisions and the reasons: [`DECISIONS.md`](DECISIONS.md).

Stack: Bun, TypeScript, React, Vite, Tailwind, Hono and Biome, run by launchd on macOS.

## License

portyx is free and open source under the [MIT License](LICENSE). Use it, change it, and share your version.

The optional Claude Code gateway (`claude-code-proxy`) is a separate project with its own license (CC BY-NC-SA 4.0, non-commercial). portyx does not ship it: you build it yourself only if you opt in.
