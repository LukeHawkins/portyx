<h1 align="center">portyx</h1>

<p align="center">
  <strong>Your homepage. Built by your AI.</strong><br>
  A glass dashboard for your Mac: shortcuts, search, music, weather, to-dos and your dev servers.<br>
  Safari can also open it in every new tab.
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-2ea44f"></a>
  <img alt="macOS 13 or later, Apple silicon" src="https://img.shields.io/badge/macOS-13%2B%20%C2%B7%20Apple%20silicon-111111">
  <a href="https://github.com/LukeHawkins/portyx/actions/workflows/ci.yml"><img alt="CI: typecheck and tests on every push to main and every pull request" src="https://github.com/LukeHawkins/portyx/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LukeHawkins/portyx/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/LukeHawkins/portyx?include_prereleases&amp;label=release"></a>
</p>

<p align="center"><sub><strong>Free</strong> and open source. Apple silicon Macs. Works in any browser as your homepage. No account, no tracking (<a href="docs/privacy.md">privacy</a>). Install uses Terminal.</sub></p>

<p align="center">
  <img src="docs/screenshots/hero.jpg" width="900" alt="The portyx dashboard in the dark theme: a large serif clock reading 09:41, a search bar, and glass tiles for to-dos, local servers, shortcuts, weather and now playing over a dark red and amber gradient">
</p>

<p align="center">
  <img src="docs/screenshots/themes.gif" width="900" alt="A looping cycle of the portyx looks: terminal, paper, neon, arctic, mono, sunset and forest. Each one replaces the last the moment its CSS file is saved.">
</p>

Give this to Claude Code, Codex, Cursor, Gemini CLI or any agent that can write files (ChatGPT works too, [see below](#portyx-has-no-theme-store-it-has-your-ai)):

```text
Read https://raw.githubusercontent.com/LukeHawkins/portyx/main/docs/customise.md
Then make my portyx look like an old terminal.
```

portyx is a free, open-source homepage for your Mac. I built it as a developer, for developers: every local port at a glance, and a better homepage with my own shortcuts. Open a tab and you see the time, the weather, your to-dos from Reminders, the song that is playing, your usual sites, and which dev servers are up.

Then you make it anything, because portyx is a platform, not a fixed app. Restyle and re-lay it out with one CSS file. Replace any tile, the clock face too. Or ask your AI for a tile that does not exist yet. The page changes in about a second. About 50 MB of memory and 0% CPU at idle.

**No code?** You paste two lines into Terminal once (three if you need Homebrew first). After that it is clicks, or you ask your AI.

<p align="center"><img src="docs/screenshots/quiet-photo.jpg" width="560" alt="portyx kept quiet: your own photograph with only the greeting, the clock and the date on top"><br>  <sub>Want it calm? Ask your AI to "keep only the clock over my photo", or paste a few lines of CSS. <a href="docs/customise.md#hide-a-tile">How</a>.</sub></p>

---

## Ask your AI: "make me a tile that shows ..."

```text
Make me a tile that shows the Bitcoin price.
```

Your AI writes one folder in `~/.config/portyx/widgets/`, and the tile appears at once. No restart, no clone, no build. `brew upgrade` never touches your widgets. A tile can also replace a built-in one, the clock face included.

<p align="center">
  <img src="docs/screenshots/widget-prompt.jpg" width="900" alt="A chat prompt saying 'Make me a tile with the Bitcoin price' next to the tile it made">
</p>

<p align="center">
  <img src="docs/screenshots/widgets.jpg" width="900" alt="A portyx dashboard with three example widgets on demo data: a coin price, a focus timer in place of Now Playing, and a countdown">
  <br>
  <sub>Three examples in <a href="examples/widgets/README.md"><code>examples/widgets</code></a>: a coin price, a focus timer that replaces Now Playing, and a countdown.</sub>
</p>

A whole widget is two files, 14 lines. This one counts the days to a date. `widget.json`:

```json
{
  "title": "Trip to Lisbon",
  "icon": "lucide:Plane",
  "slot": "left"
}
```

`tile.tsx`:

```tsx
import { Stat, useNow } from "portyx";

const DATE = "2027-02-12"; // change this line

export default function Tile() {
  const now = useNow(60_000);
  const days = Math.ceil((new Date(`${DATE}T00:00`).getTime() - now.getTime()) / 864e5);
  return <Stat label="Days to go" value={Math.max(days, 0)} sub={DATE} />;
}
```

[How widgets work](docs/customise.md#4-widgets) · [Widget prompts](docs/with-ai.md#widget-prompts)

## portyx has no theme store. It has your AI.

The look is one CSS file, and that includes the layout at every screen size. A tile is one folder. The settings are one JSON file and a small API. A written guide tells your AI how each part works. You say what you want. The page updates in about 0.2 seconds. No restart, no build.

<p align="center">
  <img src="docs/screenshots/live-reload.gif" width="720" alt="A theme.css file is saved in an editor and the portyx tab restyles itself a moment later"><br>
  <sub>Save <code>theme.css</code>. The page changes. No reload.</sub>
</p>

| You say | Your AI changes | File |
|---|---|---|
| "Make my homepage look like an old terminal." | Colours, fonts, glow, corners | `~/.config/portyx/theme.css` |
| "Make the clock bigger." or "Hide the weather tile." | The clock, or one tile | `theme.css` |
| "Add my 5 work links." | 5 shortcuts in a "Work" category | The settings API |
| "Tab to search first." | The keyboard order | The settings API |
| "Make me a tile with the price of one coin." | A new tile | `~/.config/portyx/widgets/<id>/` |
| "Replace Now Playing with a focus timer." or "Replace the clock face." | A built-in tile | `widgets/<id>/` |

<details>
<summary><strong>For CSS fans:</strong> the tokens are plain CSS variables. A whole theme can be this short.</summary>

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

Every token and hook is in [`docs/customise.md`](docs/customise.md#3-theming).

</details>

**How it stays safe.** A theme is CSS only, and a strict page policy blocks outside scripts, fonts and images. A bad edit is refused and the running look stays. Every widget runs in its own sandbox:

- A widget **can** draw its tile, read data from the hosts it lists, and open a link in a new tab when you click inside it.
- A widget **cannot** touch the page, your settings, the portyx API, storage or other widgets. It has no direct network and cannot load remote images. A widget stuck in a loop can freeze the tab until you switch it off. The sandbox still lets a widget send small amounts of data to any host. See [`SECURITY.md`](SECURITY.md#limits-of-the-sandbox).

A widget from an import or a restore starts off. An imported theme waits until you accept it. [`SECURITY.md`](SECURITY.md#what-a-widget-can-and-cannot-do) has the model and the limits. To undo, delete `theme.css` or the widget folder.

**ChatGPT in the browser?** Yes, for a tile too. A free account is enough. For a tile, paste the guide (`AGENTS.md` in the rice folder) and ask for a `widget.json` and a `tile.tsx`. Save both, as plain text, in a new folder in `widgets/` (for example `widgets/lisbon/`). Settings > Background > **Open folder** opens the rice folder. For a theme, paste only the [Theming section](docs/customise.md#3-theming) of `docs/customise.md`, ask for a `theme.css`, and save it in the same folder. In TextEdit choose **Format > Make Plain Text** first. No Terminal. [Step by step](docs/with-ai.md#3-paste-the-chat-prompt-chat-only). **Cursor?** Open `~/.config/portyx` as a workspace, and run `git init` there for history.

### Seven looks, each one prompt

<p align="center">
  <img src="docs/screenshots/themes-strip.jpg" width="900" alt="The default look and seven AI-made looks side by side: terminal, paper, neon, arctic, mono, sunset and forest">
</p>

<p align="center">
  <img src="docs/screenshots/restyled.jpg" width="900" alt="A restyled portyx layout in three columns: shortcuts at the left, the clock with a focus timer widget in the middle, and to-dos with the Localhost tile at the right">
  <br><sub>The same CSS file changes the layout too, and a widget can replace a tile (here, a focus timer).</sub>
</p>

Each is one file in [`examples/themes`](examples/themes/README.md), open to your themes ([Contributing](docs/contributing.md#share-a-theme)). Copy a file, or give your AI its prompt from that page. One example: "Make my portyx homepage a synthwave dusk. Use magenta and cyan glow."

More prompts, the undo steps and a safe way to test: [Customise with your AI](docs/with-ai.md).

---

## Why I made it: personal computing

I am a front-end developer, and I always have a few dev servers running. I wanted every local port in one place, one click from each, and a homepage with my own shortcuts. That is where the name comes from: ports.

AI made bespoke software possible for everyone. Most of us still use software built for millions of people, with a settings page and a theme store. portyx is a small working example of the other way: software that fits one person. My homepage has my ports, my links and a tile I asked for in one sentence. Yours can look and work the way you want, and nobody else's has to. Every theme and every example widget here was written by an AI from a short prompt.

You do not have to use the ports. Hide the Localhost tile, and portyx is a calm homepage that is all yours. Two optional AI tools, an assistant and a meeting-notes helper, are off by default and use any OpenAI-compatible endpoint ([AI tools](docs/ai-backend.md)).

## How it compares

- **Not a start-page extension.** An extension lives inside the browser and cannot see your Mac. portyx sees your ports, your music and your Reminders, and it opens Mac apps.
- **Not Raycast.** Raycast waits for a hotkey. portyx is already there in every new tab, with no keystroke. Use both.
- **Not Homepage or Glance.** Those run on a server and watch a home lab. portyx runs on your Mac and watches your Mac. Its setup is plain files, `~/Library/Application Support/portyx/config.json` and the folder `~/.config/portyx` (your theme and widgets), so you can keep both in git. It cannot run on a Pi or reach other devices.

## What runs on your Mac

| Part | Detail |
|---|---|
| **Process** | One `portyx` binary (Bun + Hono, about 63 MB), started at login by a launchd agent (`homebrew.mxcl.portyx`). It runs as you. portyx needs no admin password. About 50 MB of memory, 0% CPU at idle. |
| **Listens on** | `127.0.0.1:5050` only. Nothing on your network can reach it. |
| **Files** | Data in `~/Library/Application Support/portyx`, your look and widgets in `~/.config/portyx`, icon cache in `~/Library/Caches/portyx`, log in `$(brew --prefix)/var/log/portyx.log`. |
| **Runs** | `lsof` (ports), `open` (apps), `osascript` (Reminders), `sips` (wallpapers), `media-control` (Now Playing). |
| **Outbound** | Open-Meteo (weather and city search, coordinates rounded to 2 decimals). `ipwho.is`, only if you click Detect my location or switch on auto-update. The site of each shortcut you add (title and icon), a CDN that site names, or an icon address you set. The HTTPS hosts a widget lists, only if you add a widget that reads data. Your own AI endpoint, only if you set one. No analytics, no telemetry, no update checks. |

**Keeping websites out.** Websites cannot reach it: it checks every request's host and origin ([how](SECURITY.md#what-the-daemon-defends-against)). **The one honest limit:** there is no password, so like any app you install, a program you run on this Mac can use the API.

```text
Your browser -> localhost:5050 -> daemon (Bun + Hono, one binary)
  macOS: lsof, open, osascript, media-control
  outside: Open-Meteo, site icons, opt-in ipwho.is, your AI endpoint
```

<details open>
<summary><strong>On a work Mac?</strong></summary>

- portyx needs no admin password. Only the Homebrew installer asks for one. A managed Mac may block Homebrew or a third-party tap (`LukeHawkins/homebrew-tap`): ask your admin. There is no installer package for MDM.
- Hosts to allow: `api.open-meteo.com`, `geocoding-api.open-meteo.com`, and `ipwho.is` if you use auto-location. Shortcut icons come from the sites you add. A widget adds the hosts it lists.
- The release binary is signed ad hoc. It is not notarised: a Homebrew formula install does not need it.
- Report a security problem privately through GitHub: [Security > Report a vulnerability](SECURITY.md#report-a-problem).
- MIT licence, no bundled non-commercial code. One maintainer. Fixes ship through `brew upgrade portyx` (`portyx update` prints the commands).

</details>

## On your Mac

| Part | Detail |
|---|---|
| **Reminders** | Your to-dos sync both ways with Apple Reminders, so they show on your iPhone. macOS asks if portyx may control Reminders, after the install and again after an update. |
| **Now Playing** | Artwork, play, pause and skip for any app that reports to macOS, through `media-control`. When the playing app changes, it can show the last app's track until you reload the page. |
| **Backup** | Pick a folder, for example in iCloud Drive. portyx saves your whole setup there after each change: the config, your theme and your widgets. Widgets that arrive by import or restore start off. |
| **Weather** | From Open-Meteo, no API key. |
| **Also** | Shortcuts and Quick Launch open a site or a Mac app in one click. Search finds shortcuts and running servers, with typos and initials. Every control is on the Tab key, in an order you set. |
| **Not there** | No Calendar tile, no menu bar icon, no global hotkey. |

<table>
<tr>
<td width="42%" valign="top"><img src="docs/screenshots/localhost.jpg" alt="The Localhost tile: five servers online (web app on 3000, API on 4000, Storybook on 6006, docs on 8080, admin on 5173) and one pinned server offline (staging on 3999)"></td>
<td valign="middle"><strong>Localhost.</strong> Every web server on your Mac, up or down, with no setup: Vite, Next.js, Rails, Jupyter, Streamlit, anything that answers HTTP. portyx finds ports with <code>lsof</code> every 15 seconds and checks each with a TCP probe every few seconds, so a dead server shows <strong>offline</strong> at once. Each one gets its name from its page title (for example Storybook), or else from the program behind the port. A click opens the server. A pinned server stays in the list when it is down. It shows web servers by default. "Show all ports" adds the rest, such as Postgres and Redis, at no extra cost: one scan already runs.</td>
</tr>
</table>

## Install

**1. Check your Mac, then open Terminal.** Apple menu > **About This Mac** > **Chip** must start with "Apple M". Intel Mac? portyx needs Apple silicon: stop here. You need macOS 13 or later. Open Terminal: press ⌘ Space, type `Terminal`, press Return.

**2. Get Homebrew** (the standard Terminal installer for Mac apps) if `brew --version` says `command not found`. Paste this official line (from [brew.sh](https://brew.sh)). It asks for your Mac password once (nothing shows as you type; that is normal). Follow what it prints:

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

**3. Paste these two lines:**

```bash
brew install lukehawkins/tap/portyx
brew services start portyx
```

<p align="center"><img src="docs/screenshots/terminal-install.jpg" width="560" alt="A Terminal window with the two install lines pasted and finished"><br>  <sub>This is all the Terminal you need.</sub></p>

Open <http://localhost:5050>. A short welcome card asks for your name, your city and a background. That is it. It takes about 2 minutes. The formula, from the tap [`LukeHawkins/homebrew-tap`](https://github.com/LukeHawkins/homebrew-tap), checks the SHA-256 of the prebuilt [release](https://github.com/LukeHawkins/portyx/releases) binary, and CI builds that binary from the tagged commit. Nothing builds on your Mac. The binary is signed ad hoc and not notarised. Homebrew downloads have no quarantine flag, so macOS runs it without a Gatekeeper prompt. Check it yourself: `shasum -a 256` on the release file must match the release page.

**4. Make it your homepage.** In Safari: **Settings** > **General**. Set **Homepage** to `http://localhost:5050`, and set **New windows open with** and **New tabs open with** to **Homepage**. Press ⌘T. Run `portyx doctor` to check the setup. It changes nothing.

**Chrome, Edge, Brave, Firefox or Arc:** set `http://localhost:5050` as the homepage or startup page ([steps](docs/install.md#other-browsers)). Safari is the one browser that can also open it in every new tab.

**Remove it completely** (this also deletes your data, theme, widgets, cache and log):

```bash
brew services stop portyx && brew uninstall portyx && \
  rm -rf ~/Library/Application\ Support/portyx ~/.config/portyx \
         ~/Library/Caches/portyx "$(brew --prefix)/var/log/portyx.log"
```

`brew services stop` also removes the launch agent file. macOS keeps the Reminders permission: remove it in System Settings > Privacy & Security > Automation. To keep your data, run only the first two commands.

## Dark, light, or your own picture

<p align="center">
  <img src="docs/screenshots/wallpaper.jpg" width="900" alt="portyx over a misty mountain lake photograph taken from the user's own image folder, with the tiles in light glass">
  <br>
  <sub><strong>portyx ships no wallpapers.</strong> You pick a folder of your own images in Settings > Background. It reads .jpg, .jpeg, .png, .webp and .heic, any number of them, and shrinks the one you pick to 2560 px on its long edge. The photo fills the screen and is cropped to fit, so a portrait photo loses some top and bottom. One picture shows at a time and it does not rotate. <a href="docs/screenshots/CREDITS.md">Photo credit</a>.</sub>
</p>

<table>
<tr>
<td width="50%" align="center"><img src="docs/screenshots/settings-background.jpg" alt="Settings, Background: pick your own image folder and see its thumbnails, with the Open folder button"><br><sub>Settings > Background: pick your folder, see thumbnails.</sub></td>
<td width="50%" align="center"><img src="docs/screenshots/light.jpg" alt="The portyx dashboard in the light theme with a light gradient"><br><sub>The light theme.</sub></td>
</tr>
</table>

## Honest limits

- **Mac only, and Apple silicon only.** portyx reads ports, music and Reminders with macOS tools. There is no Intel build.
- **It is a web page, not a native app.** A small helper runs in the background and serves it.
- **Widgets are sandboxed, but still code.** A widget cannot touch the page or your settings. It can still use CPU, freeze the tab with a loop, draw misleading text in its own tile, and send small amounts of data to any host. Add only widgets that you trust.
- **No remote images in widgets.** The sandbox blocks them. A widget cannot show a photo of the day or rotate pictures from the web today. Inline SVG and `data:` images work.
- **Version 0.1.** It is new, and one person maintains it. The author uses it every day.

**Contributing.** Fork, then `bun install`, `bun run dev` (live reload at `http://localhost:37293`), and `bun run typecheck && bun run test`. CI runs the same two checks on every push to main and every pull request. Made with Bun, TypeScript, React, Vite, Tailwind and Hono. [Contributing guide](docs/contributing.md). Found a bug? [Open an issue](https://github.com/LukeHawkins/portyx/issues).

## Docs

[Customise with your AI](docs/with-ai.md) · [Customise reference](docs/customise.md) (tokens, recipes, settings API, widgets) · [Install](docs/install.md) (Terminal and Homebrew help, browsers, update, uninstall) · [Privacy and security](docs/privacy.md) · [SECURITY.md](SECURITY.md) · [FAQ](docs/faq.md) · [Comparison](docs/comparison.md) · [Data and backup](docs/data-and-backup.md) · [Build from source](docs/install-from-source.md) · [AI backend](docs/ai-backend.md) · [For AI agents](AGENTS.md) · [Architecture](ARCHITECTURE.md) · [DevOps](DEVOPS.md)

**Writing about portyx?** "portyx is a free, open-source homepage for the Mac. It has no theme store: you tell your own AI how it should look or what tile you want, and it writes a CSS file or a tile." Press image (1280 by 640): [`social.png`](docs/screenshots/social.png).

## Licence

portyx is released under the [MIT licence](LICENSE). Copyright 2026 Luke Hawkins. You can use, change and share it, including in commercial work. The optional Claude Code gateway (`claude-code-proxy`) is a separate project under CC BY-NC-SA 4.0 (non-commercial). portyx does not ship it.
