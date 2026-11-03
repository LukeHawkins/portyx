<!-- LOGO -->

# portyx

**A calm, beautiful new-tab page for your Mac that also shows what is running on it.**

portyx turns the Safari new tab into a frosted-glass dashboard: shortcuts and apps, Now Playing, weather, to-dos, and the local web servers you run (if you are a developer). It runs only on your Mac, with no account, no cloud and no tracking. It is free and open source (MIT). You make it yours in Settings, or by asking your AI coding agent to change the code.

![The portyx dashboard in the dark theme with the aurora gradient](docs/screenshots/hero-dark-aurora.png)

> **Early developer preview. Install needs Terminal once. After that, everything is in Settings.**
> - **No Terminal?** There is no app to download yet. Ask a developer friend: they need about 10 minutes, then you change 3 Safari settings in 1 minute. Send them this: *"Please install portyx on my Mac by following the Install section of its README: https://github.com/LukeHawkins/portyx"*. A one-command Homebrew install is coming. To hear when it ships, click **Watch** at the top of this page, then **Custom**, then **Releases**.
> - **Terminal is fine?** Paste one block of commands. See [Install](#install).
> - **What it costs your Mac:** 1 login item (a program macOS starts when you log in) and about 50 MB of memory. It is a web page that a small helper on your Mac serves to Safari, not a native app.
>
> Not a developer? Skip the "Service monitor" and anything about servers.

## What you get

- **Shortcuts.** Open a website or launch a Mac app with one click. Website shortcuts get their icon and title on their own.
- **Quick Launch.** Pin your most-used shortcuts to a row of icons.
- **Search.** Type to find a shortcut or a running web service, even with typos or just the initials. Press Enter to open it, a web address, or a Google search. portyx can remember what you open through it. That history stays on your Mac, and you can turn it off.
- **Now Playing.** The song that plays on your Mac, with artwork, and play, pause and skip. When `media-control` is not installed, the tile shows an install hint.
- **To-dos.** A short list that syncs with Apple Reminders, so it also shows on your iPhone.
- **Weather and clock.** Weather from Open-Meteo. No API key needed. A fresh install has no city, so the Weather tile asks you to set one. The clock greets you by the first word of your macOS full name. You can change it in Settings.
- **Service monitor (for developers).** See every web server that runs on your Mac (`localhost:3000`, `:5173` and so on), and whether it is up or down. Web servers show first. "Show all ports" lists the rest. Pin the ones you care about.
- **Your look.** 6 gradients (midnight, dusk, aurora, ember, slate, mist), any plain colour, or a folder of your own images. Light or dark theme and an accent colour. All in Settings, no code.
- **Automatic backup.** Pick a folder, for example in iCloud Drive. portyx saves a copy of your setup after each change.
- **Optional AI.** An AI assistant and a meeting-notes tool, if you connect an AI endpoint. See [AI features](#ai-features-optional).
- **Keyboard and accessibility.** You can reach every control with the Tab key, and you choose which areas come first. Dialogs are native: they hold the focus, close with Escape and return the focus when they close. portyx honours your Mac's reduced motion and reduced transparency settings. The light theme keeps muted text at a contrast of 7:1 or better.

### What it looks like

A grid of rounded glass tiles floats over a soft gradient. A large clock and a search bar sit at the centre. The tiles around them hold your shortcuts, the song that plays, the weather, your to-dos and your local servers. Dark is the default look, and a light theme is one click away.

![The portyx dashboard in the light theme](docs/screenshots/dashboard-light.png)

On the first start, a short welcome card asks for your name, your city and a background. You can skip it.

![The first-run welcome card with name, city and background choices](docs/screenshots/welcome-first-run.png)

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

```bash
brew install oven-sh/bun/bun media-control      # Bun runs portyx. media-control reads Now Playing.
git clone https://github.com/LukeHawkins/portyx.git    # download the code into a "portyx" folder
cd portyx                                         # go into that folder
bun install                                       # download the parts portyx needs
bash ops/install.sh                               # build portyx, install it and start it
sleep 3 && curl -s -o /dev/null -w '%{http_code}\n' http://localhost:5050/   # prints 200 when it runs (000 means not running yet: see Troubleshooting)
```

- If macOS asks to install developer tools when you run `git`, click **Install**, wait, then paste the block again.
- `ops/install.sh` asks no questions, and you can run it again at any time. When it works, it prints a line with a check mark and `serving http://localhost:5050`. It is about 190 lines of shell, so you can read it first. To see what it would do without a change, run `bash ops/install.sh --dry-run`.
- `oven-sh/bun` is the official Homebrew tap from the Bun team. Bun is also available from https://bun.sh.
- The block downloads from Homebrew, GitHub and the npm registry (`bun install`). The build itself runs on your Mac. There are no tagged releases yet. To pin a version, run `git checkout <commit>` before `bun install`.

What the script writes on your Mac:
- 1 file in `~/Library/LaunchAgents/` that tells macOS to start portyx at login and restart it if it stops. A second one appears only if you set up the Claude Code gateway.
- Logs in `~/Library/Logs/portyx/`.
- The `portyx` program in `~/.local/bin/` (set `PORTYX_BIN_DIR` to use another folder). The dashboard is inside it. If that folder is not on your `PATH`, the script prints a hint. Add the folder to `PATH` to run `portyx doctor`.

### 2. Make it your Safari new tab (you do this by hand)

1. Open Safari, then **Settings**, then **General**.
2. Set **Homepage** to `http://localhost:5050`.
3. Set **New windows open with** to **Homepage**.
4. Set **New tabs open with** to **Homepage**.
5. Press ⌘T. You see portyx. On the first visit, a welcome card asks for your name and your city. You can skip it.

Other browsers (Chrome, Arc, Firefox): set `http://localhost:5050` as the start page. To use it as the new tab, most of them need an extension. Those steps are not written yet.

### 3. Allow Reminders (once, by hand)

The first time portyx syncs your to-dos, macOS asks if it can control Reminders. Click **OK**. If you say no, the to-do list still works on your Mac. It only does not sync to Reminders. The list also stays local when Reminders is turned off.

### Ask someone to install it

Forward this note to a developer friend, or paste it into an AI coding agent such as Claude Code:

```text
Please install portyx on my Mac: https://github.com/LukeHawkins/portyx
Follow the "Install" section of its README. It takes about 10 minutes.
Then set my Safari homepage to http://localhost:5050.
```

### Update

```bash
cd portyx && git pull && bun install && bash ops/install.sh
```

### Uninstall

```bash
bash ops/uninstall.sh --dry-run    # list what it would remove, change nothing
bash ops/uninstall.sh              # stop the agents, remove plists, the installed program, ops/bin, ops/.gateway-src, logs and cache
```

The script keeps your data (`~/Library/Application Support/portyx/`, `~/.config/portyx/`). To delete it too, run `bash ops/uninstall.sh --purge`. It lists the folders and asks you to type `yes`. It never touches your backup folder.

Then:
1. Delete the `portyx` folder. This also deletes `.env.local`, if you made one.
2. To remove the Reminders permission, open System Settings, then Privacy & Security, then Automation.
3. Set your Safari homepage back.
4. Optional: `brew uninstall bun media-control`.

## Customise

Change the look and the content from Settings, or by editing files. Edits show within about 0.2 s, with no restart. [`docs/customise.md`](docs/customise.md) covers 4 things: the `config.json` file, the settings API (`curl`), your own `theme.css`, and how to add a widget. A person who uses an AI coding agent can point the agent at that file.

## AI features (optional)

portyx ships no AI. If you have an OpenAI-compatible endpoint and a token for it, 2 tools work: **AI Assistant** (a chat) and **Meeting Notes** (a transcript in, tidy notes out).

1. Open Settings > Advanced > AI backend.
2. **Base URL:** enter the address without `/v1`, for example `http://localhost:8787`. portyx adds `/v1/chat/completions` itself. Leave it empty to use `http://127.0.0.1:8787`.
3. **Token:** paste it in the Token field and click Save. The field is write-only: portyx never shows the token again. The line under it says "Connected: a token is stored". **Remove token** deletes it.
4. **Terminal route for the token:** put `LLM_GATEWAY_TOKEN=<token>` in `.env.local` before you run `bash ops/install.sh`. The installer stores it once. It never overwrites a token that already exists.
5. **Add a shortcut to open a tool.** In the Shortcuts tile, click **Add a shortcut**. Set the kind to **Tool**. Choose "AI Assistant" or "Meeting Notes". Save. Click the new shortcut to open the tool.

With no backend (no token stored), the Tool kind is hidden in the form. Tool shortcuts that exist stay in your config and come back when you add a token.

The browser never holds the token. It calls the daemon at `/api/ai/v1`, and the daemon adds the token and forwards the request. Your prompts go to the endpoint you chose, and only then.

The optional Claude Code gateway (a local program that answers through your Claude Code login) is in [`DEVOPS.md`](DEVOPS.md), section "LLM gateway".

## Privacy and security

### What leaves your Mac

- **Weather:** requests to Open-Meteo. They carry your coordinates rounded to 2 decimals. They run every 15 minutes by default (Settings > Advanced > Intervals, minimum 60 s) while the daemon runs.
- **Place search:** when you type a city in Settings (or in the welcome card), the text you type goes over HTTPS to the Open-Meteo geocoding service (`geocoding-api.open-meteo.com`) when you press Search. The query needs 2 to 100 characters. The result coordinates are rounded to 2 decimals. Nothing is sent until you press Search.
- **IP auto-detect:** a request over HTTPS to `ipwho.is`. That service sees your public IP address. It is **off** by default. A fresh install makes no IP lookup. It runs only after you click "Detect my location" in the welcome card, or switch on "Keep my location up to date from my IP address" in Settings > Weather Location. When it is on, it also runs once each time the daemon starts. To turn it off, switch the toggle off and choose a city. The detected coordinates are rounded to 2 decimals. The terminal route is in [`docs/customise.md`](docs/customise.md).
- **Shortcut titles and icons:** the daemon fetches the shortcut URL and its favicon. It follows up to 3 redirects. It never follows a redirect to a private address on another origin. The browser loads no remote images.
- **AI requests:** only when you connect a backend. They go through the daemon proxy to the endpoint you chose. The opt-in Claude Code gateway passes your prompts to Anthropic.

Nothing else. portyx has no account, no analytics and no telemetry. It makes no update checks. It loads no fonts and uses no CDNs. It does not read your Safari history or bookmarks.

### How the daemon protects itself

- It listens on `127.0.0.1` only. Other devices on your network cannot reach it.
- **Host check (every request, pages and reads too):** the `Host` header must be `localhost`, `127.0.0.1` or `[::1]`. This blocks DNS-rebinding attacks.
- **Origin check (POST, PUT, PATCH, DELETE):** when a request carries an `Origin` header, it must be the daemon's own address. So a website you visit cannot change your setup or launch apps. A request with no `Origin` header (curl, your own scripts) passes. Reads (GET) have no Origin check: the Host check and the browser's CORS rules stop other websites from reading the replies.
- **One guard for everything:** the Host check runs on every request. The Origin and JSON checks run on every write, including the live event stream route. Every response also carries `X-Frame-Options: DENY`, so no other page can embed the dashboard.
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
| An unreadable config | If `config.json` cannot be read, portyx moves it to `config.json.corrupt-<time>` in the same folder, starts with defaults and shows a banner. It never deletes the file. |
| Your theme file (optional) | `~/.config/portyx/theme.css` (or `PORTYX_RICE_DIR`) |
| Icon and title cache | `~/Library/Caches/portyx/` (rebuilt on its own) |

A general Mac backup often skips `Application Support`, so portyx has its own backup:

- **Export:** in Settings > Backup, "Export" saves one JSON file. "Import" loads it. The file holds no secrets.
- **Automatic backup:** pick a backup folder in Settings (a synced folder such as iCloud Drive is best). Or set `PORTYX_BACKUP_DIR` in `.env.local` before you run `ops/install.sh`. The daemon then saves a timestamped copy after each change and keeps the newest 20.
- **New Mac:** install portyx, set the same backup folder, and open the app. A fresh config shows a notice with a "Restore" button. Or use "Import" with an exported file.

## Requirements and limits

- **macOS only.** portyx uses macOS tools to read ports, music and Reminders. It does not run on Windows or Linux. It is built on current macOS. Older versions are not tested.
- **Homebrew, git and Bun** to install and run it.
- **`media-control`** (Homebrew) powers Now Playing. Without it, the rest still works.
- **Safari** is the documented browser.
- **Early developer preview.** About 110 test files cover the daemon and the dashboard (`bun run test`). A release workflow runs only when a version tag is pushed. There is no CI on normal pushes and no release yet. Expect rough edges.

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
| Now Playing is empty | Run `brew install media-control`. The tile shows this hint when the helper is missing. |
| You want to check the setup | Run `portyx doctor`. It reads your install and changes nothing. The `portyx` command is the compiled binary that the Homebrew install adds. A source install has no `portyx` command. |
| A "Reconnecting…" pill shows | The browser lost the daemon. Check that portyx runs (see the first row). The pill goes away when it returns. |
| A banner says an edit of `config.json` was ignored | portyx kept the settings it had. It keeps your edit as `config.json.rejected-<time>` after its next write. See [`docs/customise.md`](docs/customise.md), section "A bad edit". |
| A banner says the config was recovered, or cannot be saved | Recovered: your old file is kept as `config.json.corrupt-<time>`. Open it, fix it and copy what you need. Cannot be saved: the data folder is read-only. Fix its permissions, then reload. |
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
