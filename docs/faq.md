# FAQ and troubleshooting

## Questions

**Does it run on Windows, Linux or Intel Macs?** No. portyx is macOS only, and the Homebrew build is for Apple silicon.

**Is it a native app?** No. It is a web page that a small helper on your Mac serves to Safari. The helper is a login item that restarts if it stops. That is why there is no global hotkey and no menu bar icon.

**Is it free?** Yes. portyx is open source under the [MIT licence](../LICENSE). The optional Claude Code gateway is a separate project with a non-commercial licence. portyx does not ship it.

**Who is it for?** A developer made it for developers: every local port at a glance, and a better homepage with your shortcuts. It is also for Mac users who live in a browser and want a start page that fits them. You need Terminal for the install. You do not need to code: your AI can.

**How much does it use?** Under 100 MB of memory and about 0% CPU when idle. The owner measured the daemon in November 2026. With no dashboard tab open, the daemon stops its scans.

**Which browsers work?** All of them, at `http://localhost:5050`. Safari opens it in every new tab through its homepage setting. Chrome, Edge, Brave and Firefox can open it as the startup page or homepage, but a new tab there stays the browser's own page. portyx suggests no extension. See [Other browsers](install.md#other-browsers).

**Does it work on a work Mac?** It needs Homebrew and a third-party tap, which a managed Mac may block. Ask your admin. [What it installs](install.md#what-it-installs) lists everything it adds. Hosts to allow: [How portyx works](how-it-works.md#on-a-work-mac).

**How does Now Playing read the song?** It uses `media-control`, which reads what macOS reports as Now Playing. That covers Apple Music and browser media. It is pushed, not polled. When the playing app changes, the tile can show stale info until you refresh the page.

**What does "Show all ports" cost?** Nothing extra. One `lsof` scan already runs every 15 seconds. The tile only filters the list. It stays on your Mac.

**Do wallpapers rotate?** No. You pick one image and it stays. The folder can hold any number of images. portyx lists the supported files directly in that folder (`.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`) and ignores subfolders. It shrinks the one you pick to at most 2560 px on its long edge.

**Can I hide a tile or move one?** Yes. To hide a tile, use the switches in Settings > Layout, or pick a look (Calm, Balanced or Full). A hidden tile is not drawn and does not load. See [Looks](customise.md#looks) and [Hide a tile](customise.md#hide-a-tile). To move a tile, use a few lines of CSS in `theme.css`: see [Move a tile](customise.md#move-a-tile).

**Can I add my own tile, or replace one?** Yes. A tile is called a widget. Ask your AI: "Make me a tile that shows the Bitcoin price." It writes one folder in `~/.config/portyx/widgets/`, and the tile shows at once. A widget can also replace any built-in tile, the clock face included. You need no clone, no Bun and no Homebrew change. See [Widgets](customise.md#4-widgets) and the [examples](../examples/widgets/README.md).

**Is a widget safe?** A widget is your own code, so treat it like any program you run. Each widget runs in its own sandboxed frame, not in the dashboard page. A widget cannot touch the page, your settings, the portyx API, the storage or other widgets. It has no direct network. It can read data only through the portyx proxy, from the hosts that its `widget.json` lists. It can ask the page to open a link in a new tab, but only after you click inside that widget, and only 1 tab for each click.

The sandbox has limits. A widget can still use CPU and draw misleading text inside its own tile. A widget that loops freezes the dashboard tab. To recover, set `PORTYX_WIDGETS=off`, add its id to `disabledWidgets` in `config.json`, or delete its folder. A widget can send data to a host that it lists. It can also send small amounts of data to any host by WebRTC or link preconnect. The runtime blocks these as a best effort, and a determined widget can get round that. It can move the dashboard tab back or forward in its history. It cannot load a URL of its choice in the tab. Add only widgets that you wrote or trust, and read a widget before you turn it on. These steps protect you:
- A widget that arrives with an import or a restore starts off. You turn it on in Settings > Widgets.
- An imported theme waits until you click **Use**.
- The portyx proxy reads only the hosts that the widget lists. It reads HTTPS only, public addresses only, and sends no cookie.
- The daemon never runs widget code. It only compiles the file.

Never put a key or a secret in a widget: it travels in exports and backups. The full model is in [`SECURITY.md`](../SECURITY.md#what-a-widget-can-and-cannot-do).

**Can a widget show a photo of the day, or rotate pictures?** Not from the web today. The sandbox blocks remote images, so a widget cannot load a picture from a web address. A widget can draw inline SVG or use a `data:` image that is inside its own file.

**Can a widget break my homepage?** A widget with an error shows a small error card ("This widget has a problem.") in its own tile. The rest of the dashboard keeps working. Save the fixed file and the tile recovers. A widget that replaces the clock keeps the search bar and the Settings button, so it cannot lock you out. A widget is code, so one that loops forever can freeze the dashboard tab while it runs. It cannot draw outside its own tile. To fix that, close the tab and delete the widget folder in `~/.config/portyx/widgets/` (or switch it off in Settings > Widgets if the tab still responds). Then open the tab again. A tile that does not load, or a theme that hides something, never changes your data: delete `theme.css` or the widget folder to go back.

**Does the Localhost tile show Postgres or Redis?** Not by default. It shows ports that answer HTTP, and any port you pin. "Show all ports" in the tile lists the rest. Clicking a server opens it.

**Does it work with Raycast?** Yes. Use both. See the [comparison](comparison.md).

**How do I update?** Run `portyx update` in Terminal, or `brew upgrade portyx`. When a new version is out, portyx shows a small notice in the corner of the page with the command to copy. The notice only informs: portyx never installs an update by itself. To stop the daily check, switch off Settings > Advanced > Check for updates.

**Does it need an AI?** No. The AI is for customising. The dashboard works with none. The chat and meeting-notes tools need an [AI backend](ai-backend.md).

**Does it track me?** No. See [Privacy](privacy.md).

**Is it stable?** It is version 0.1: new, with one maintainer, and the author uses it every day. About 110 test files cover the daemon and the dashboard. A CI workflow ([`ci.yml`](../.github/workflows/ci.yml)) runs the typecheck and the tests on every push to `main` and every pull request. A release workflow builds the binary when a version tag is pushed. If the project stops, nothing breaks: the binary keeps running, the licence is MIT, and your setup is plain files you can export.

## Problems

| Problem | Fix |
|---|---|
| The new tab shows a Safari error page | Run `curl -s -o /dev/null -w '%{http_code}\n' http://localhost:5050/`. Anything but `200` means portyx is not running. Run `brew services start portyx`. |
| You want to check the setup | Run `portyx doctor`. It changes nothing. |
| You want to see what went wrong | `tail -f $(brew --prefix)/var/log/portyx.log` |
| Port 5050 is already in use | Run `lsof -nP -iTCP:5050 -sTCP:LISTEN` to see which app uses it. Quit that app. A source install and a Homebrew install share the port: run one. |
| `brew: command not found` | Install Homebrew from https://brew.sh |
| To-dos do not reach Reminders | System Settings > Privacy & Security > Automation: allow Reminders for the program macOS lists. |
| Now Playing is empty | Run `brew install media-control`. The tile shows this hint when the helper is missing. |
| A "Reconnecting..." pill shows | The browser lost the daemon. Check that portyx runs (first row). The pill goes away when it returns. |
| A banner says an edit of `config.json` was ignored | portyx kept the settings it had. It keeps your edit as `config.json.rejected-<time>` after its next write. See [A bad edit](customise.md#a-bad-edit). |
| A banner says the config was recovered | Your old file is kept as `config.json.corrupt-<time>`. Open it, fix it and copy what you need. |
| A banner says the config cannot be saved | The data folder is read-only. Fix its permissions, then reload. |
| The AI tools say "unauthorised" | Paste the token again in Settings > Advanced > AI backend. |
| You set `WALLPAPERS_DIR` and see no images | The folder does not exist. Pick a folder in Settings > Background. |
| My theme does nothing | Check Settings > Background for "Custom theme: active" or an error. The file must be `~/.config/portyx/theme.css` and at most 256 KB. |
| A widget tile says "This widget has a problem." | Read the reason under it. Run `portyx check` for the same error with the file. Save the fixed file and the tile recovers. |
| A widget does not show | Look in Settings > Widgets. The switch may be off. A widget from an import or a restore starts off. |
| `portyx check` reports a forbidden import | A widget may import only `react`, `react/jsx-runtime` and `portyx`. |
| `portyx check` says "react has no export X" | The frame runs a small React-compatible runtime. Use only the names in [React names that work](customise.md#react-names-that-work). |
| A widget image or `localStorage` does not work | The sandbox blocks remote images and storage. Use inline SVG or a `data:` image, and keep no saved value. See [The sandbox](customise.md#the-sandbox). |
| A widget cannot read its data | Its host must be in `hosts` in `widget.json`, as an exact HTTPS host name. A free API can also answer 429: read less often. |
| An imported theme does not apply | portyx holds it until you click **Use** (in Settings > Background, in Settings > Backup, or in the notice after a restore). |
| My light theme broke | Scope light values under `:root.light`. See [Theming](customise.md#3-theming). |

Source install problems (`bun`, `git`, `ops/install.sh`):

| Problem | Fix |
|---|---|
| `bun: command not found` | `brew install oven-sh/bun/bun`. If you used the bun.sh installer, open a new Terminal window. |
| `bun install` fails | Check your internet connection, then run it again. |
| `ops/install.sh` stops with an error | Run it from the `portyx` folder after `bun install`. Read the last lines it prints. |
| `Permission denied` | Run it as `bash ops/install.sh`. Do not use `sudo`. |
