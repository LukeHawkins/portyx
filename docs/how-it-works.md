# How portyx works

This page holds the detail that the README leaves out: what runs on your Mac, what each tile does, backgrounds, a whole widget, and notes for a work Mac.

## What runs on your Mac

| Part | Detail |
|---|---|
| **Process** | One `portyx` binary (Bun + Hono, about 63 MB). A launchd agent (`homebrew.mxcl.portyx`) starts it at login. It runs as you. portyx needs no admin password. It uses under 100 MB of memory and about 0% CPU at idle. |
| **Listens on** | `127.0.0.1:5050` only. Nothing on your network can reach it. |
| **Files** | Data in `~/Library/Application Support/portyx`. Your look and widgets in `~/.config/portyx`. Icon cache in `~/Library/Caches/portyx`. Log in `$(brew --prefix)/var/log/portyx.log`. |
| **Runs** | `lsof` (ports), `open` (apps), `osascript` (Reminders), `sips` (wallpapers), `media-control` (Now Playing). |
| **Outbound** | Open-Meteo (weather and city search, coordinates rounded to 2 decimals). `ipwho.is`, only if you click Detect my location or switch on auto-update. The site of each shortcut you add (title and icon), a CDN that site names, or an icon address you set. The HTTPS hosts a widget lists, only if you add a widget that reads data. Your own AI endpoint, only if you set one. No analytics, no telemetry. `api.github.com`, once a day, to ask if a new version is out (turn it off in Settings). |

Websites cannot reach the helper: it checks the host and origin of every request ([how](../SECURITY.md#what-the-daemon-defends-against)). There is no password. A program that you run on this Mac can use the API, like any app you install.

```text
Your browser -> localhost:5050 -> daemon (Bun + Hono, one binary)
  macOS: lsof, open, osascript, media-control
  outside: Open-Meteo, site icons, opt-in ipwho.is, your AI endpoint
```

## On a work Mac

- portyx needs no admin password. Only the Homebrew installer asks for one. A managed Mac may block Homebrew or a third-party tap (`LukeHawkins/homebrew-tap`). Ask your admin. There is no installer package for MDM.
- Hosts to allow: `api.open-meteo.com`, `geocoding-api.open-meteo.com`, and `ipwho.is` if you use auto-location. Shortcut icons come from the sites you add. A widget adds the hosts it lists.
- The release binary is signed ad hoc. It is not notarised. A Homebrew formula install does not need it.
- Report a security problem privately through GitHub: [Security > Report a vulnerability](../SECURITY.md#report-a-problem).
- MIT licence, no bundled non-commercial code. One maintainer. Fixes ship through `brew upgrade portyx` (`portyx update` prints the commands).

## What each tile does

| Part | Detail |
|---|---|
| **Reminders** | Your to-dos sync both ways with Apple Reminders, so they show on your iPhone. macOS asks if portyx may control Reminders, after the install and again after an update. |
| **Now Playing** | Artwork, play, pause and skip for any app that reports to macOS, through `media-control`. When the playing app changes, the tile can show the last app's track until you reload the page. |
| **Backup** | On by default, in a `backups` folder on this Mac. For a copy that survives a lost Mac, pick a folder, for example in iCloud Drive. portyx saves your whole setup there after each change: the config, your theme and your widgets. Widgets that arrive by import or restore start off. See [Data and backup](data-and-backup.md). |
| **Weather** | From Open-Meteo, no API key. |
| **Also** | Shortcuts and Quick Launch open a site or a Mac app in one click. Search finds shortcuts and running servers, with typos and initials. Every control is on the Tab key, in an order you set. |
| **Not there** | No Calendar tile, no menu bar icon, no global hotkey. |

### Localhost

<table>
<tr>
<td width="42%" valign="top"><img src="screenshots/localhost.jpg" alt="The Localhost tile: five servers online (web app on 3000, API on 4000, Storybook on 6006, docs on 8080, admin on 5173) and one pinned server offline (staging on 3999)"></td>
<td valign="middle">The Localhost tile shows every web server on your Mac, up or down, with no setup. portyx finds ports with <code>lsof</code> every 15 seconds. It checks each with a TCP probe every few seconds, so a dead server shows <strong>offline</strong> at once. Each server gets its name from its page title (for example Storybook), or else from the program behind the port. A click opens the server. A pinned server stays in the list when it is down. The tile shows web servers by default. "Show all ports" adds the rest, such as Postgres and Redis, at no extra cost: one scan already runs. When the tile is hidden, search still lists your local servers.</td>
</tr>
</table>

## Dark, light, or your own picture

portyx ships no wallpapers. You pick a folder of your own images in Settings > Background. It reads `.jpg`, `.jpeg`, `.png`, `.webp` and `.heic` files, any number of them. It shrinks the one you pick to 2560 px on its long edge. The photo fills the screen and is cropped to fit, so a portrait photo loses some top and bottom. One picture shows at a time. It does not rotate. [Photo credit](screenshots/CREDITS.md).

<p align="center">
  <img src="screenshots/wallpaper.jpg" width="900" alt="portyx over a misty mountain lake photograph taken from the user's own image folder, with the tiles in light glass">
</p>

<table>
<tr>
<td width="50%" align="center"><img src="screenshots/settings-background.jpg" alt="Settings, Background: pick your own image folder and see its thumbnails, with the Open folder button"><br><sub>Settings > Background: pick your folder, see thumbnails.</sub></td>
<td width="50%" align="center"><img src="screenshots/light.jpg" alt="The portyx dashboard in the light theme with a light gradient"><br><sub>The light theme.</sub></td>
</tr>
</table>

## A whole widget

A widget is two files, 14 lines. This one counts the days to a date. Your AI writes it in `~/.config/portyx/widgets/<id>/` and the tile appears at once. `brew upgrade` never touches your widgets. All the details are in [Customise: Widgets](customise.md#4-widgets).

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

Three more examples are in [`examples/widgets`](../examples/widgets/README.md): a coin price, a focus timer that replaces Now Playing, and a countdown. Widget prompts are in [Customise with your AI](with-ai.md#widget-prompts).

## Writing about portyx

Short description: "portyx is a free, open-source homepage for the Mac. It has no theme store: you tell your own AI how it should look or what tile you want, and it writes a CSS file or a tile." Press image (1280 by 640): [`social.png`](screenshots/social.png).
