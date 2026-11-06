<h1 align="center">portyx</h1>

<p align="center">
  <strong>Your new tab. Built by your AI.</strong><br>
  A glass dashboard for your Mac: shortcuts, search, music, weather, to-dos and your dev servers.<br>
  Tell Claude Code, Codex, Cursor or ChatGPT how it should look. The tab changes while you watch.
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-2ea44f"></a>
  <img alt="macOS 13 or later, Apple silicon" src="https://img.shields.io/badge/macOS-13%2B%20%C2%B7%20Apple%20silicon-111111">
  <a href="https://github.com/LukeHawkins/portyx/actions/workflows/ci.yml"><img alt="CI: typecheck and tests on every push to main and every pull request" src="https://github.com/LukeHawkins/portyx/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LukeHawkins/portyx/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/LukeHawkins/portyx?include_prereleases&amp;label=release"></a>
</p>

<p align="center"><sub><strong>Free</strong> and open source. Mac only. Works in any browser. No account, no tracking. About 50 MB of memory and 0% CPU at idle. Install uses Terminal.</sub></p>

<p align="center">
  <img src="docs/screenshots/hero.jpg" width="900" alt="The portyx dashboard in the dark theme: a large serif clock reading 09:41, a search bar, and glass tiles for to-dos, local servers, shortcuts, weather and now playing over a dark red and amber gradient">
</p>

<p align="center">
  <img src="docs/screenshots/themes.gif" width="900" alt="A looping cycle of the portyx looks: terminal, paper, neon, arctic, mono, sunset and forest. Each one replaces the last the moment its CSS file is saved.">
</p>

<p align="center">
  <img src="docs/screenshots/quiet.jpg" width="560" alt="portyx kept quiet: only the greeting, the clock and the date on a dark gradient"><br>
  <sub>Want it calm? Hide any tile, or keep only the clock. A few lines of CSS. <a href="docs/customise.md#hide-a-tile">How</a>.</sub>
</p>

portyx is a free, open-source homepage for your Mac. Open a tab and you see the time, the weather, your to-dos from Reminders, the song that is playing, your usual sites, and which dev servers are up.

- **Yours, completely.** The whole look is one CSS file, layout included. Tell your AI what you want, and the tab changes in about a second.
- **Your Mac at a glance.** Every local dev server with one click to open it, plus Now Playing, Reminders and the weather.
- **Light and local.** About 50 MB of memory and 0% CPU at idle. No account, no tracking.

<sub>For Mac users who want a better homepage, and developers who want their servers in view. You do not need to code.</sub>

---

## portyx has no theme store. It has your AI.

The look is one CSS file, and that includes the layout at every screen size. The settings are one JSON file and a small API. A written guide tells your AI how each part works. You say what you want.

Give this to Claude Code, Codex, Cursor, Gemini CLI or any agent that can write files:

```text
Read https://raw.githubusercontent.com/LukeHawkins/portyx/main/docs/customise.md
Then make my portyx new tab look like an old terminal.
```

The page updates in about 0.2 seconds. No restart, no build.

<p align="center">
  <img src="docs/screenshots/live-reload.gif" width="720" alt="A theme.css file is saved in an editor and the portyx tab restyles itself a moment later"><br>
  <sub>Save <code>theme.css</code>. The tab changes. No reload.</sub>
</p>

| You say | Your AI changes | File |
|---|---|---|
| "Make my new tab look like an old terminal." | Colours, fonts, glow, corners | `~/.config/portyx/theme.css` |
| "Make the clock bigger." or "Hide the weather tile." | The clock, or one tile | `theme.css` |
| "Add my 5 work links." | 5 shortcuts in a "Work" category | The settings API |
| "Tab to search first." | The keyboard order | The settings API |
| "Add a tile with the price of one coin." | A new tile | The source code (a clone) |

<details>
<summary><strong>For rice fans:</strong> the tokens are plain CSS variables. A whole theme can be this short.</summary>

```css
:root {                                    /* dark */
  --accent: oklch(0.8 0.15 160);
  --glass-fill: oklch(0.2 0.03 250 / 0.5);
  --glass-blur: 22px;
  --radius: 0.75rem;
  --font-display: "New York", Georgia, serif;
}
:root.light { --accent: oklch(0.45 0.15 160); --glass-fill: oklch(1 0 0 / 0.8); }
.clock-time { font-size: clamp(5rem, min(14vw, 20vh), 12rem); }   /* bigger clock */
.tile-weather { display: none; }                                  /* no weather tile */
```

</details>

Every token and hook is in [`docs/customise.md`](docs/customise.md#3-theming).

**How it stays safe.** It only listens on this Mac. Websites cannot reach it, and neither can other devices. portyx only changes your new tab. A theme is CSS only, and a strict page policy blocks outside scripts, fonts and images. A bad edit is refused and the running look stays. To undo a theme, delete `~/.config/portyx/theme.css`. There is no password: like any app you install, a program you run on this Mac can use it. Details in [`SECURITY.md`](SECURITY.md).

**ChatGPT in the browser?** A free account is enough. Paste only the [Theming section](docs/customise.md#3-theming) of `docs/customise.md` and ask for a `theme.css`. Then open Settings > Background, click **Open folder**, and save the CSS there as `theme.css`. In TextEdit choose **Format > Make Plain Text** first. No Terminal. [Step by step](docs/with-ai.md#3-paste-the-chat-prompt-chat-only). **Cursor?** Open `~/.config/portyx` as a workspace, and run `git init` there for history.

### Seven looks, each one prompt

<p align="center">
  <img src="docs/screenshots/themes-strip.jpg" width="900" alt="The default look and seven AI-made looks side by side: terminal, paper, neon, arctic, mono, sunset and forest">
</p>

Each is one file in [`examples/themes`](examples/themes/README.md). Copy a file, or give your AI its prompt:

- **terminal:** "Make my portyx new tab look like a green terminal. Use monospace, green on near-black and crisp corners."
- **paper:** "Make my portyx new tab look like a warm editorial page. Use ink on cream and serif accents."
- **neon:** "Make my portyx new tab a synthwave dusk. Use magenta and cyan glow."
- **arctic:** "Make my portyx new tab calm and cool. Use frosted blue-grey and light glass."
- **mono:** "Make my portyx new tab stark and brutalist. Use black and white, hard square edges, no glass and no blur."
- **sunset:** "Make my portyx new tab look like the 1970s. Use burnt orange, cream and brown, with rounded shapes."
- **forest:** "Make my portyx new tab calm and green. Use sage and forest green with soft glass. It must look right in both light and dark mode."

More prompts, the undo steps and a safe way to test: [Customise with your AI](docs/with-ai.md). `examples/themes` is open to your themes: see [Contributing](docs/contributing.md#share-a-theme).

---

## Why I made it

I wanted a homepage I could shape completely. Start pages give you a theme store and a few switches. I wanted to describe the look in my head and get exactly that. So portyx keeps its whole look in one CSS file, with a guide your AI can read. Every theme in this README was written by an AI from a short prompt.

I am also a front-end developer, and I always have a few dev servers running. I wanted every local port in one place, one click from each. That is where the name comes from: ports. You do not have to use it. Hide the Localhost tile, and portyx is a calm homepage that is all yours.

I also wired in two AI tools, an assistant and a meeting-notes helper, that run on my Claude Code subscription through [claude-code-proxy](https://github.com/i-am-logger/claude-code-proxy), a separate project by i-am-logger. That part is optional and off by default. portyx works fully without it, and the tools can use any OpenAI-compatible endpoint instead. See [AI tools](docs/ai-backend.md).

## How it compares

- **Not a start-page extension.** An extension lives inside the browser and cannot see your Mac. portyx sees your ports, your music and your Reminders, and it opens Mac apps.
- **Not Raycast.** Raycast waits for a hotkey. portyx is already there in every new tab, with no keystroke. Use both.
- **Not Homepage or Glance.** Those run on a server and watch a home lab. portyx runs on your Mac and watches your Mac. Its config is two plain files, `~/Library/Application Support/portyx/config.json` and `~/.config/portyx/theme.css`, so you can keep both in git. It cannot run on a Pi or reach other devices.

## Install

**1. Check your Mac.** Apple menu > **About This Mac** > **Chip** must start with "Apple M". Intel Mac? portyx needs Apple silicon: stop here. You need macOS 13 or later.

**2. Open Terminal.** Press ⌘ Space, type `Terminal`, press Return.

**3. Get Homebrew** (the standard Terminal installer for Mac apps) if `brew --version` says `command not found`. Paste this official line (from [brew.sh](https://brew.sh)). It asks for your Mac password once (nothing shows as you type; that is normal). Follow what it prints:

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

**4. Paste these two lines:**

```bash
brew install lukehawkins/tap/portyx
brew services start portyx
```

Open <http://localhost:5050>. A short welcome card asks for your name, your city and a background. That is it. It takes about 2 minutes. The formula, from the tap [`LukeHawkins/homebrew-tap`](https://github.com/LukeHawkins/homebrew-tap), installs the prebuilt, checksummed [release](https://github.com/LukeHawkins/portyx/releases) binary. Nothing builds on your Mac.

**5. Make it your homepage.** In Safari: **Settings** > **General**. Set **Homepage** to `http://localhost:5050`, and set **New windows open with** and **New tabs open with** to **Homepage**. Press ⌘T. Run `portyx doctor` to check the setup. It changes nothing.

**Chrome, Edge, Brave, Firefox or Arc:** set `http://localhost:5050` as the homepage or startup page ([steps](docs/install.md#other-browsers)). Safari is the one browser that can also open it in every new tab.

**What it installs.** The `portyx` program, `media-control` (for Now Playing), and one small background program that macOS starts at login (a launchd agent, `homebrew.mxcl.portyx`). It uses port 5050 on your Mac only. Your data is in `~/Library/Application Support/portyx`, and the log is `$(brew --prefix)/var/log/portyx.log`. macOS asks if portyx may control Reminders, after the install and again after an update. Only the Homebrew installer asks for your password; portyx itself needs none. A managed Mac may block Homebrew or a third-party tap: ask your admin ([details](docs/install.md#what-it-installs)).

**Remove it:**

```bash
brew services stop portyx && brew uninstall portyx
```

Your data stays. To delete it too, remove `~/Library/Application Support/portyx`, `~/.config/portyx`, `~/Library/Caches/portyx` and the log `$(brew --prefix)/var/log/portyx.log`.

---

## What it shows

- **Shortcuts, Quick Launch and Search.** Open a site or a Mac app in one click. Search finds shortcuts and running servers, with typos and initials. History stays on your Mac and you can turn it off.
- **Now Playing.** Artwork, play, pause and skip. It reads what macOS reports as Now Playing, through `media-control`: Apple Music, browser media and more. When the playing app changes, it can show the last app's track until you reload the tab.
- **To-dos and weather.** To-dos sync with Apple Reminders, so they show on your iPhone too. Weather comes from Open-Meteo, no API key.
- **Backup and keyboard.** Pick a folder, for example in iCloud Drive, and portyx saves your setup there after each change. Every control is on the Tab key, in an order you set.

<table>
<tr>
<td width="42%" valign="top"><img src="docs/screenshots/localhost.jpg" alt="The Localhost tile: five servers online (web app on 3000, API on 4000, Storybook on 6006, docs on 8080, admin on 5173) and one pinned server offline (staging on 3999)"></td>
<td valign="middle"><strong>Localhost.</strong> Every web server on your Mac, up or down, with no setup. portyx finds ports with <code>lsof</code> every 15 seconds and checks each with a TCP probe every few seconds, so a dead server shows <strong>offline</strong> at once. A click opens the server. A pinned server stays in the list when it is down. It shows web servers by default. "Show all ports" adds the rest, such as Postgres and Redis, at no extra cost: one scan already runs.</td>
</tr>
</table>

### Dark, light, or your own picture

<p align="center">
  <img src="docs/screenshots/wallpaper.jpg" width="900" alt="portyx over a misty mountain lake photograph taken from the user's own image folder, with the tiles in light glass">
  <br>
  <sub><strong>portyx ships no wallpapers.</strong> You pick a folder of your own images in Settings > Background. It reads .jpg, .jpeg, .png, .webp and .heic, any number of them. One picture shows at a time and it does not rotate. <a href="docs/screenshots/CREDITS.md">Photo credit</a>.</sub>
</p>

<p align="center">
  <img src="docs/screenshots/light.jpg" width="900" alt="The portyx dashboard in the light theme with a light gradient">
</p>

## Honest limits

- **Mac only, and Apple silicon only.** portyx reads ports, music and Reminders with macOS tools. There is no Intel build.
- **You install it in Terminal, with Homebrew.** Two lines, about 2 minutes. There is no app to drag.
- **It is a web page, not a native app.** A small helper runs in the background and serves it. There is no global hotkey and no menu bar icon, and none is planned.
- **Early preview.** Expect rough edges. There is no calendar tile.
- **A theme can restyle, hide, reorder and move tiles.** A new tile needs the source code. [AGENTS.md](AGENTS.md) tells an AI every step.

## Privacy

No account, no analytics, no telemetry, no update checks. Exactly what leaves your Mac: weather and city search go to Open-Meteo (coordinates rounded to 2 decimals). A location lookup by IP (`ipwho.is`) runs only when you click Detect my location (one request), or at each start if you switch on auto-update. Icons and titles come from the site of each shortcut you add, a CDN that site names, or an icon address you set. AI tools use only an endpoint you set up yourself: portyx has no AI inside, and the AI that customises it is your own tool, under its own terms. Details: [Privacy](docs/privacy.md).

## Contributing

```text
Your browser -> http://localhost:5050 -> daemon (Bun + Hono, one binary)
                                    |- macOS: lsof, open, osascript (Reminders), media-control
                                    '- outside: Open-Meteo (weather), site icons,
                                       opt-in ipwho.is, optional AI endpoint
```

Fork, then `bun install`, `bun run dev` (live reload at `http://localhost:37293`), and `bun run typecheck && bun run test`. CI runs the same two checks on every push to main and every pull request. Made with Bun, TypeScript, React, Vite, Tailwind and Hono. [Contributing guide](docs/contributing.md). Found a bug? [Open an issue](https://github.com/LukeHawkins/portyx/issues).

## Docs

[Customise with your AI](docs/with-ai.md) · [Customise reference](docs/customise.md) (tokens, recipes, settings API) · [Install](docs/install.md) (Terminal and Homebrew help, browsers, update, uninstall) · [Privacy and security](docs/privacy.md) · [FAQ](docs/faq.md) · [Comparison](docs/comparison.md) · [Data and backup](docs/data-and-backup.md) · [Build from source](docs/install-from-source.md) · [AI backend](docs/ai-backend.md) · [For AI agents](AGENTS.md) · [Architecture](ARCHITECTURE.md) · [DevOps](DEVOPS.md)

## Write about portyx

> portyx is a free, open-source new-tab dashboard for the Mac. It has no theme store: you tell your own AI how it should look, and it rewrites one CSS file.

Press image (1280 by 640): [`social.png`](docs/screenshots/social.png).

## Licence

portyx is released under the [MIT licence](LICENSE). Copyright 2026 Luke Hawkins. You can use, change and share it, including in commercial work. The optional Claude Code gateway (`claude-code-proxy`) is a separate project under CC BY-NC-SA 4.0 (non-commercial). portyx does not ship it.
