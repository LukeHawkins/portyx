<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/lockup-accent-paper.svg">
    <img src="docs/brand/lockup-accent.svg" width="280" alt="portyx">
  </picture>
</h1>

<p align="center"><strong>Your homepage, made by asking.</strong></p>

<p align="center">Software for an audience of one. A free homepage for your Mac that fits you.</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-111111"></a>
  <img alt="macOS 13 or later, Apple silicon" src="https://img.shields.io/badge/macOS-13%2B%20%C2%B7%20Apple%20silicon-111111">
  <a href="https://github.com/LukeHawkins/portyx/actions/workflows/ci.yml"><img alt="CI: typecheck and tests on every push to main and every pull request" src="https://github.com/LukeHawkins/portyx/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LukeHawkins/portyx/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/LukeHawkins/portyx?include_prereleases&amp;label=release&amp;color=111111"></a>
</p>

<p align="center">
  <img src="docs/screenshots/hero.gif" width="880" alt="An animation. A calm page at localhost:5050 shows a large clock over a mountain lake. The user asks their AI to bring back the to-dos, the weather and the shortcuts, and they appear. Then they ask for a tile that counts down to a trip to Lisbon, and the tile appears.">
</p>

<sub>The two asks: "Bring back my to-dos, the weather and my shortcuts." Then "Add a tile that counts down to my trip to Lisbon."<br><strong>Free and open source.</strong> Mac only, Apple silicon. No account, no tracking. Works in any browser. <a href="#install">Install with Homebrew</a> (it uses Terminal).</sub>

## Your things, your way

portyx is a homepage and new-tab page that runs on your Mac. It holds your things: your links, your to-dos from Apple Reminders, the weather where you are, what is playing, every dev server you have running, or a tile that nobody else would ever need.

You decide what is on it and how it looks. You do not hunt through settings or a theme store. You tell your own AI what you want, and it changes plain files on your Mac. No AI needed for the basics: the welcome card and Settings pick the look, your photo and the tiles.

## Make it yours by asking

Use the AI you already have: Claude Code, Codex or any agent that can write files. A ChatGPT chat works too: it writes the file, and you save it. portyx has no AI inside. It is built open so your AI can change it easily, and it puts a guide written for AIs in the same folder.

<p align="center">
  <img src="docs/screenshots/ask-write-see.jpg" width="900" alt="Three steps. One: you ask your AI for a tile that counts down to your trip to Lisbon. Two: it writes plain files in the portyx config folder. Three: the countdown tile appears on your homepage.">
</p>

| You say | Your AI writes | In `~/.config/portyx/` |
|---|---|---|
| "Keep only the clock over my photo." | The look and the layout | `theme.css` |
| "Make me a tile that counts down to my trip." | A new tile, or a new face for a built-in one | `widgets/<id>/tile.tsx` and `widget.json` |

The page changes in about a second. No restart, no build. To undo, delete the file. More prompts, undo steps and a safe way to test: [Customise with your AI](docs/with-ai.md).

<details>
<summary><strong>See a whole widget: two files, 14 lines</strong></summary>

This one counts the days to a date. Your AI writes it in `~/.config/portyx/widgets/<id>/` and the tile appears at once.

`widget.json`:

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

Three more in [`examples/widgets`](examples/widgets/README.md). The rules are in [Customise: Widgets](docs/customise.md#4-widgets).

</details>

## Start with a look

Pick a starting point in the welcome card or in Settings, or ask your AI. Each tile also has its own on/off switch.

<p align="center">
  <img src="docs/screenshots/looks.jpg" width="900" alt="The three looks over the same lake photograph, from least to most. Calm shows the greeting, the time and the date. Balanced, the default, adds shortcuts, weather and to-dos. Full shows everything, including the Localhost dev-server tile and Now Playing.">
</p>

Search and Settings appear in Calm when you move the mouse. Use your own photos in Settings > Background. Full adds the Localhost tile: every dev server on your Mac, found with `lsof` every 15 seconds, with no setup.

## Install

**Mac only, Apple silicon only.** Check: Apple menu > **About This Mac** > **Chip** must start with "Apple M". Intel Mac? portyx needs Apple silicon: stop here. You need macOS 13 or later. The install uses Terminal: press ⌘ Space, type `Terminal`, press Return.

**1. Get Homebrew** (the standard Terminal installer for Mac apps) if `brew --version` says `command not found`. Paste this official line (from [brew.sh](https://brew.sh)). It asks for your Mac password once (nothing shows as you type; that is normal). Follow what it prints:

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

**2. Paste these two lines:**

```bash
brew install lukehawkins/tap/portyx
brew services start portyx
```

Open <http://localhost:5050>. A short welcome card asks for your name, your city, a background and a look. It takes about 2 minutes. Nothing builds on your Mac: Homebrew checks the SHA-256 of the prebuilt [release](https://github.com/LukeHawkins/portyx/releases) binary. The binary is signed ad hoc; a Homebrew install does not need notarisation.

**3. Make it your homepage.** In Safari: **Settings** > **General**. Set **Homepage** to `http://localhost:5050`, and set **New windows open with** and **New tabs open with** to **Homepage**. Press ⌘T. Run `portyx doctor` to check the setup. It changes nothing.

**Chrome, Edge, Brave, Firefox or Arc:** set `http://localhost:5050` as the homepage or startup page ([steps](docs/install.md#other-browsers)). Safari is the one browser that can also open it in every new tab. To remove it: `brew services stop portyx && brew uninstall portyx` ([full removal and updates](docs/install.md#stop-or-uninstall)).

**4. Ask for your first change.** Give this to your AI:

```text
Read https://raw.githubusercontent.com/LukeHawkins/portyx/main/docs/customise.md
Then make a portyx tile that counts down the days to my next holiday.
```

## Why I made it

<table>
<tr>
<td valign="top">

I am a full-stack developer, so my Mac always runs several things at once: a web app, an API, a database. Each one listens on a port, such as `localhost:3000` or `localhost:5173`. With so many open at the same time, it got very confusing. Ports are invisible: you cannot see which ones are open, what runs on each, or which one stopped. portyx started as a start page that showed every open port by name, one click from each. That is where the name comes from: ports.

Then I slowly added the things I reached for every day: my shortcuts, a music player, buttons that run my AI skills, my to-dos, the weather. It stopped being a dashboard. It became my starting point for every task, the hub for everything I do in a day.

None of it was built for anyone else. Each part exists because I needed it. Along the way I saw that I no longer changed it by hand: I asked my AI, and it changed the files. That is personal computing: software that fits one person, made by asking. So I built portyx further to make that easy for everyone: plain files, small parts that an AI can change one at a time, a guide written for AIs, and widgets that run in a sandbox. Then I released it, so you can make yours.

Most software is built for millions of people. Your homepage can hold your things and work the way you want, and nobody else's has to. The ports tile is optional.

</td>
<td width="360" valign="top"><img src="docs/screenshots/why-ports.jpg" width="360" alt="Every port, one click away: the Localhost tile listing demo dev servers with their ports, next to the Weather and Now Playing tiles"></td>
</tr>
</table>

## Safe to trust

- **Local only.** A small helper serves the page at `http://localhost:5050`. It listens on `127.0.0.1` only, so nothing on your network can reach it. No analytics, no telemetry. One check a day asks GitHub for a new version; turn it off in Settings.
- **What leaves your Mac.** Weather and city search go to Open-Meteo, with coordinates rounded to 2 decimals. Each shortcut you add fetches the title and icon of its site. A widget reads only the hosts it lists. Your own AI endpoint is used only if you set one. The full list is in [Privacy](docs/privacy.md).
- **Sandboxed widgets.** Each widget runs in its own sandboxed frame with no network of its own. It reads data only through portyx, from the hosts it lists. It cannot touch the page, your settings, the portyx API or other widgets. A widget from an import or a restore starts off.
- **Light and open.** MIT licence. It uses under 100 MB of memory and about 0% CPU at idle.

Widgets are still code, so add only widgets you trust. The [honest limits](#honest-limits) and [SECURITY.md](SECURITY.md) say what the sandbox does and does not stop.

<details>
<summary><strong>How is it different from a start-page extension, Raycast, Homepage or Glance?</strong></summary>

- **Not a start-page extension.** An extension lives inside the browser and cannot see your Mac. portyx sees your ports, your music and your Reminders, and it opens Mac apps.
- **Not Raycast.** Raycast waits for a hotkey. portyx is already there in every new tab. Use both.
- **Not Homepage or Glance.** Those run on a server and watch a home lab. portyx runs on your Mac and watches your Mac. It cannot run on a Pi or reach other devices. [Comparison](docs/comparison.md).

</details>

<details>
<summary><strong>Can I use it on a work Mac?</strong></summary>

portyx needs no admin password. Only the Homebrew installer asks for one. A managed Mac may block Homebrew or a third-party tap, so ask your admin. There is no installer package for MDM. The hosts to allow are in [How it works](docs/how-it-works.md#on-a-work-mac).

</details>

## Honest limits

- **Mac only, and Apple silicon only.** There is no Intel build.
- **It is a web page, not a native app.** A small helper runs in the background and serves it.
- **No password.** Like any app you install, a program you run on this Mac can use the API. Websites cannot: the helper checks every request ([how](SECURITY.md#what-the-daemon-defends-against)).
- **Widgets are sandboxed, but still code.** A widget can use CPU, freeze the tab with a loop, draw misleading text in its own tile, and send small amounts of data to any host. See [SECURITY.md](SECURITY.md#limits-of-the-sandbox).
- **No remote images in widgets.** Inline SVG and `data:` images work.
- **Version 0.1.** It is new, and one person maintains it. The author uses it every day.

## Docs

Built with TypeScript, Bun, Hono, React and Vite. [Customise with your AI](docs/with-ai.md) · [Customise reference](docs/customise.md) · [Install](docs/install.md) · [How it works](docs/how-it-works.md) · [Privacy and security](docs/privacy.md) · [SECURITY.md](SECURITY.md) · [FAQ](docs/faq.md) · [Comparison](docs/comparison.md) · [Data and backup](docs/data-and-backup.md) · [AI backend](docs/ai-backend.md) · [Example themes](examples/themes/README.md) · [Example widgets](examples/widgets/README.md) · [Contributing](docs/contributing.md) · [For AI agents](AGENTS.md)

## Licence

portyx is released under the [MIT licence](LICENSE). Copyright 2026 Luke Hawkins. You can use, change and share it, including in commercial work. The optional Claude Code gateway (`claude-code-proxy`, by i-am-logger) is a separate third-party project under CC BY-NC-SA 4.0 (non-commercial). portyx does not ship it. See [AI backend](docs/ai-backend.md#claude-code-gateway-optional).
