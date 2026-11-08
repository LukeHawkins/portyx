# Security

portyx runs a local daemon on your Mac. It listens on `127.0.0.1` only, and it can launch apps and read and write files in its own data folder. So a security bug matters, even though nothing is exposed to the internet.

## Report a problem

Please report a vulnerability privately. Do not open a public issue.

1. Open the repository on GitHub: https://github.com/LukeHawkins/portyx
2. Go to **Security**, then **Report a vulnerability**.
3. Describe what an attacker can do, and the steps to reproduce it.

This is a personal open source project. There is no fixed response time, but every report is read, and a fix is released as soon as it is ready.

## Supported versions

Only the latest `main` gets security fixes.

## What the daemon defends against

- **Other websites.** The Host check applies to every request, including the dashboard pages. The `Host` must be a loopback host (`localhost`, `127.0.0.1` or `[::1]`). This blocks DNS rebinding. The other browser rules apply to `/api/*` and to `/widgets/*` (the compiled widget modules), so a link from another site can still load the dashboard page but cannot read or write the API or load a widget. These rules are: a browser request marked cross-site by `Sec-Fetch-Site` is rejected, and a same-site request is rejected in production. A write request (POST, PUT, PATCH, DELETE) that has an `Origin` header must come from the daemon's own address. A write with a body must send `application/json`. In production, no CORS header is sent to any other origin.
- **Framing and scripts.** Every response, API responses included, carries `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `Cross-Origin-Resource-Policy: same-origin`, so another page cannot embed the dashboard. Every dashboard page response (not an `/api/*` response) also carries a Content-Security-Policy with `frame-ancestors 'none'`. The CSP limits where the page loads scripts, styles, fonts and images from: only its own origin (images may also be `data:` or `blob:`).
- **The AI token.** The daemon keeps the optional AI gateway token in `<config dir>/ai-token` (mode 0600), or reads env `PORTYX_AI_TOKEN`. The dashboard never holds it. The browser calls the daemon proxy at `/api/ai/v1/chat/completions`, and the daemon adds the `Authorization` header. The token never appears in `config.json`, an export, a backup, a log line or any response. `GET /api/ai/status` only says whether a token is set. The proxy removes any `Authorization` and `Cookie` header from the browser request, forwards only `chat/completions`, limits the body to 1 MB and accepts only `https:` upstream URLs, or `http:` on this Mac only.
- **Outbound fetches (SSRF).** The daemon fetches shortcut pages and favicons only over `http:` and `https:`. It follows up to 3 redirects. It never follows a redirect to a private address on another origin. SVG favicons are never cached or served (the daemon requests the URL, then drops an SVG by its content type), because an SVG can carry script. A shortcut that points to a local or private address gets a title and icon fetch only when you created or edited it in the dashboard or through the API during the current daemon run. A shortcut that came from an import, a restore, a hand edit of `config.json` or an earlier run is fetched only when its host is public.
- **Body size.** A write to `/api` is limited to 256 KB (413 above). The AI proxy has its own limit of 1 MB. The config import has its own limit of 16 MB, because it can carry the rice bundle.
- **Private files.** The data files (config, to-dos, AI token, backups) are written with mode 0600.
- **Import and restore.** Importing a config file never takes the AI gateway address or the folder paths (wallpaper folder, backup folder) from the file. It keeps your own current values for all three. A restore keeps the 2 folder paths too. A restore takes the gateway address from the backup only when it is empty or an http(s) URL on this Mac (host 127.x, localhost or [::1]). The backup folder can be shared or synced, so any other gateway address is ignored. The restore then keeps your current gateway and returns the note `gateway_not_restored`. Backups never hold the AI token, so the dashboard tells you to reconnect it. A crafted file cannot redirect your prompts or point the daemon at another folder.
- **The rice bundle (widgets and theme).** An export and a backup carry `theme.css` and the widget files (`tile.tsx`, `widget.json`) of your rice folder. They never carry the generated guides or any other file. The daemon reads only regular files inside the rice folder, and skips a link that leads outside it. An import or restore checks every path before it writes anything: only `theme.css` and `widgets/<id>/tile.tsx` or `widgets/<id>/widget.json` are allowed. A `..` path, an absolute path, any other file, a duplicate, a file over its limit, a total over 2 MB and text that is not UTF-8 refuse the whole file. The daemon writes each file by temp file and rename, and refuses to write through a link. Before it replaces a local rice file that has other content, it copies that file to `<rice>/.replaced/<timestamp>/` (same relative path). The answer lists the files in `replacedFiles`, names the folder in `replacedDir` and holds the note `rice_files_replaced`. So an import or restore never destroys a newer local widget.
- **Widgets arrive switched off.** A widget is code that runs in the dashboard page. A backup folder can be shared or synced, so a planted backup must not be able to run code. Every widget in an imported or restored bundle is added to `settings.disabledWidgets`, and the answer lists it in `widgetsOff` with the note `widgets_off`. A widget that already exists here and is replaced by the bundle also goes off. You turn each widget on in Settings, after you have looked at it.
- **Switched-off widgets stay off.** An import or restore joins the lists: the new `disabledWidgets` holds this Mac's list, the list in the file and the arriving ids. It never drops the id of a widget that exists on this Mac, so an import cannot turn on a widget that you switched off. The daemon drops an id when no widget folder with that name exists on this Mac. A config `PATCH` that sets `disabledWidgets` drops such ids too, so a stale id never fills the limit of 24.
- **A theme from a file is held, not applied.** A theme can change how the dashboard looks, for example hide the widget switches. So an imported or restored `theme.css` is written as `theme.incoming.css` and is not active. The answer has `themeIncoming: true` and the note `theme_incoming`, and `GET /api/theme` has `incoming: true`. You choose: `POST /api/theme/incoming/accept` copies your current `theme.css` to `.replaced/` and makes the incoming theme the theme, and `POST /api/theme/incoming/discard` deletes it. Both are writes, so the browser rules above apply. Accept refuses when `theme.css` is a link (a dotfile manager owns it). An export never includes `theme.incoming.css` or `.replaced/`.
- **Widget fetch proxy.** A widget reads outside data only through `GET /api/widgets/<id>/fetch?url=<https url>`. The rules: the widget must be on, and the URL host must be in the `hosts` list of its manifest (exact match, no wildcard). The URL must be `https:`, with no user name or password and no custom port. The daemon resolves the host and refuses it when any address is not public. It follows a redirect only on the same origin, and checks each address again. It sends no cookie and no `Authorization` header from the browser or from the user, only `accept` and `user-agent`. The call is GET only. The answer is JSON or text, at most 1 MB, with a 10 second timeout, and text goes back as `text/plain`. Each widget has a request rate limit (a burst of 4, then one call every 5 seconds), and all widgets together run at most 8 calls at once. Over a limit, the daemon answers 429 with the code `rate_limited`.
- **Untrusted input.** Ports, app names, URLs, folder paths and imported config files are validated before the daemon uses them. Wallpaper files are served only from the folder you picked, never through `..` or a symlink out of it.

## What an enabled widget can do

A widget is code that you chose to run. When you switch it on, it runs in the dashboard page with the full power of the page. Read the code before you switch it on, and trust only your own widgets and widgets from a source you know.

An enabled widget can:
- Call every `/api/*` route as the page does. This includes launching apps, changing settings, switching other widgets on, running an import and using the AI proxy with your token.
- Read and change the whole page (the DOM). So it can draw a fake Settings screen or fake switches.
- Send data out of the page. The CSP rule `connect-src 'self'` stops `fetch` and similar calls, but it does not stop navigation, `window.open` or WebRTC. A widget can send data to any host this way.

The proxy rules above limit what a widget reads from the network. They do not limit what a widget does in the page. The switches and the held theme exist so that a file cannot turn on code or hide the switches without your action.

Widget sources travel in exports and in backups. If you write an API key or another secret in a widget source, the key goes into every export and every backup file, and into a backup folder that is shared or synced. Keep secrets out of widget files.

## Known limits

These are documented, not hidden:

- Weather location lookups call outside services. Place search (when you press Search in Settings or the welcome card) sends the text you typed to the Open-Meteo geocoding service. IP auto-detect sends a request to `ipwho.is`, which sees your public IP address. IP auto-detect is off by default. "Detect my location" sends one request per click. Only the Settings toggle repeats it, once at each daemon start. Stored coordinates are rounded to 2 decimals.
- The favicon fetch resolves a host name to check that it is a public address, then fetches it, and the fetch resolves the name again. A DNS-rebinding server can answer differently the second time (a race). So a hostile shortcut URL could, in theory, make the daemon fetch one page from a private address on your network. The only parts that come back to you are the page title and an image. This gap is not closed yet.
- The widget proxy has the same race. It resolves the host, checks that every address is public, then fetches, and the fetch resolves the name again. A DNS-rebinding server could answer with a private address the second time. The `https:` rule limits this: the server must show a valid certificate for the host name, and a private address rarely holds one. The race is not closed.
- A request with no `Origin` header (for example `curl` from your own Terminal) is allowed. Any program already running on your Mac can therefore use the API. The Host check and the browser checks on `/api/*` (`Sec-Fetch-Site`, `Origin`, content type) stop websites, not local programs.
- The daemon has no password. It trusts every program that runs as you on this Mac.
- The opt-in Claude Code gateway sends your AI prompts to Anthropic. Its binary is built from third-party source, pinned to one commit.
