# Privacy and security

The short version: portyx runs on your Mac, listens on `127.0.0.1` only, and has no account and no tracking.

portyx runs on your Mac. It has no account, no analytics and no telemetry. One check a day asks GitHub if a new version is out; you can turn it off in Settings. It loads no fonts and uses no CDNs. It does not read your Safari history or bookmarks.

## What leaves your Mac

| What | Where it goes | When |
|---|---|---|
| Weather | Open-Meteo, with your coordinates rounded to 2 decimals | Every 15 minutes by default, while the daemon runs. Change it in Settings > Advanced > Intervals (minimum 60 seconds). |
| Place search | Open-Meteo geocoding (`geocoding-api.open-meteo.com`), over HTTPS | Only when you press Search for a city. The query is 2 to 100 characters. |
| IP auto-detect | `ipwho.is`, over HTTPS. That service sees your public IP address. | **Off by default.** "Detect my location" (welcome card or Settings) sends one request per click. Only "Keep my location up to date from my IP address" in Settings > Weather Location repeats it, once at each daemon start, and it stays off until you switch it on. |
| Update check | `api.github.com`, over HTTPS, one anonymous request (no cookie, no account, no data about you except what any web request carries) | Once a day, starting a few minutes after the daemon starts. **On by default.** Turn it off in Settings > Advanced > Check for updates, or start the daemon with `PORTYX_UPDATE_CHECK=off`. portyx never installs anything by itself: it shows a notice with the command `portyx update`. |
| Shortcut titles and icons | The shortcut's own site, a CDN it names, or an `iconUrl` you set | When you add a shortcut. The daemon fetches the page and its favicon. It follows up to 3 redirects and never follows one to a private address on another origin. The browser loads no remote images. |
| Widget data | The HTTPS hosts that a widget lists in its `widget.json`, read by the daemon for the widget | Only when you add a widget that reads outside data and it is on. portyx ships no widget. Each widget has its own refresh time. |
| AI requests | The endpoint you chose | Only if you connect an [AI backend](ai-backend.md). The opt-in Claude Code gateway passes your prompts to Anthropic. |

Nothing else. The widget row and the AI row send nothing until you set them up yourself.

**Your own AI tool is separate.** When you ask Claude, ChatGPT or another assistant to restyle portyx, that tool gets the files you give it, under its own terms. portyx has no AI inside and never sees your chat.

## How the daemon protects itself

- It listens on `127.0.0.1` only. Other devices on your network cannot reach it.
- **Host check, every request:** the `Host` header must be `localhost`, `127.0.0.1` or `[::1]`. This blocks DNS-rebinding attacks.
- **Origin check, every write (POST, PUT, PATCH, DELETE):** a request with an `Origin` header must come from the daemon's own address. A website you visit cannot change your setup or launch apps. `curl` and your own scripts send no `Origin` and pass.
- **JSON only:** every change must be `application/json`. A plain web form cannot send that.
- **No CORS in production:** a page on another port cannot read your config, to-dos or search history.
- **No framing:** every response carries `X-Frame-Options: DENY`.
- **Backup files:** portyx writes timestamped backups of your config (and your theme and widgets) to `~/Library/Application Support/portyx/backups`, or to the folder you choose. They stay on this Mac unless you choose a synced folder.
- **Wallpaper files:** the daemon serves only image files directly inside the folder you chose. A name with a path in it is refused. A symlink must point inside that folder.
- **Input checks:** a shortcut opens only `http` and `https` addresses or an app name, through `open` with a fixed argument list and no shell. Reminders text goes to `osascript` as data, never as code.
- **The AI token never reaches the browser.** The daemon adds it to the request. It is not in `config.json`, exports, backups or logs.
- **Widgets are your own code.** A widget reads outside data only through the daemon proxy, and only from the hosts in its manifest, over HTTPS, at public addresses. A widget that arrives with an import or a restore starts off, and an imported theme waits until you accept it. A widget runs in its own sandboxed frame: it cannot touch the page, your settings or the portyx API, and it cannot load remote images. Add only widgets that you trust. See [What a widget can and cannot do](../SECURITY.md#what-a-widget-can-and-cannot-do).
- **No password.** Programs that already run on your Mac as you can call the API, like any local tool.

The full list, with the known limits, is in [`SECURITY.md`](../SECURITY.md).

## What the daemon can do

The daemon is the only part that touches your Mac. It runs `lsof` to find listening ports, `open` to launch a site or an app you saved, `osascript` to sync Reminders, `sips` to shrink wallpaper images, and `media-control` to read Now Playing. It runs as you. It has no admin rights and runs no shell on your input.

It has no password. Any program that already runs on your Mac as you can call it. A web page you visit cannot: the Host and Origin checks above refuse it.

## Permissions it asks for

- **Automation for Reminders**, to sync to-dos. Optional. After an update, macOS can ask again.
- A folder dialog, when you click "Choose..." in Settings.

It needs no Full Disk Access, no Accessibility access and no admin password.

## Report a problem

Report a security bug privately: on GitHub, open **Security**, then **Report a vulnerability**. Details are in [`SECURITY.md`](../SECURITY.md).
