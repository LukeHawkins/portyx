# FAQ and troubleshooting

## Questions

**Does it run on Windows, Linux or Intel Macs?** No. portyx is macOS only, and the Homebrew build is for Apple silicon.

**Is it a native app?** No. It is a web page that a small helper on your Mac serves to Safari. The helper is a login item that restarts if it stops. That is why there is no global hotkey and no menu bar icon. None is planned.

**Is it free?** Yes. portyx is open source under the [MIT licence](../LICENSE). The optional Claude Code gateway is a separate project with a non-commercial licence. portyx does not ship it.

**Who is it for?** Mac users who live in a browser and want a better start page, and developers who want their local servers on it. You need Terminal for the install. You do not need to code.

**How much does it use?** About 50 MB of memory and 0% CPU when idle. The owner measured the daemon in November 2026. With no dashboard tab open, the daemon stops its scans.

**Which browsers work?** All of them, at `http://localhost:5050`. Safari opens it in every new tab through its homepage setting. Chrome, Edge, Brave and Firefox can open it as the startup page or homepage, but a new tab there stays the browser's own page. portyx suggests no extension. See [Other browsers](install.md#other-browsers).

**Does it work on a work Mac?** It needs Homebrew and a third-party tap, which a managed Mac may block. Ask your admin. [What it installs](install.md#what-it-installs) lists everything it adds.

**How does Now Playing read the song?** It uses `media-control`, which reads what macOS reports as Now Playing. That covers Apple Music and browser media. It is pushed, not polled. When the playing app changes, the tile can show stale info until you refresh the page.

**What does "Show all ports" cost?** Nothing extra. One `lsof` scan already runs every 15 seconds. The tile only filters the list. It stays on your Mac.

**Do wallpapers rotate?** No. You pick one image and it stays. The folder can hold any number of images. portyx lists the supported files directly in that folder (`.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`) and ignores subfolders. It shrinks the one you pick to at most 2560 px on its long edge.

**Can I hide a tile or move one?** Yes, with a few lines of CSS in `theme.css`. See [Hide a tile](customise.md#hide-a-tile) and [Move a tile](customise.md#move-a-tile). Hiding hides the tile only. It still loads its data.

**Does the Localhost tile show Postgres or Redis?** Not by default. It shows ports that answer HTTP, and any port you pin. "Show all ports" in the tile lists the rest. Clicking a server opens it.

**Does it work with Raycast?** Yes. Use both. See the [comparison](comparison.md).

**Does it need an AI?** No. The AI is for customising. The dashboard works with none. The chat and meeting-notes tools need an [AI backend](ai-backend.md).

**Does it track me?** No. See [Privacy](privacy.md).

**Is it stable?** It is version 0.1: new, with one maintainer, and the author uses it every day. About 110 test files cover the daemon and the dashboard. A CI workflow ([`ci.yml`](../.github/workflows/ci.yml)) runs the typecheck and the tests on every push to `main` and every pull request. A release workflow builds the binary when a version tag is pushed.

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
| My light theme broke | Scope light values under `:root.light`. See [Theming](customise.md#3-theming). |

Source install problems (`bun`, `git`, `ops/install.sh`):

| Problem | Fix |
|---|---|
| `bun: command not found` | `brew install oven-sh/bun/bun`. If you used the bun.sh installer, open a new Terminal window. |
| `bun install` fails | Check your internet connection, then run it again. |
| `ops/install.sh` stops with an error | Run it from the `portyx` folder after `bun install`. Read the last lines it prints. |
| `Permission denied` | Run it as `bash ops/install.sh`. Do not use `sudo`. |
