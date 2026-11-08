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

- **Other websites.** The Host check applies to every request, including the dashboard pages. The `Host` must be a loopback host (`localhost`, `127.0.0.1` or `[::1]`). This blocks DNS rebinding. The other browser rules apply to `/api/*` only, so a link from another site can still load the dashboard page. These rules are: a browser request marked cross-site by `Sec-Fetch-Site` is rejected, and a same-site request is rejected in production. A write request (POST, PUT, PATCH, DELETE) that has an `Origin` header must come from the daemon's own address. A write with a body must send `application/json`. In production, no CORS header is sent to any other origin.
- **Framing and scripts.** Every response, API responses included, carries `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `Cross-Origin-Resource-Policy: same-origin`, so another page cannot embed the dashboard. Every dashboard page response (not an `/api/*` response) also carries a Content-Security-Policy with `frame-ancestors 'none'`. The CSP limits where the page loads scripts, styles, fonts and images from: only its own origin (images may also be `data:` or `blob:`).
- **The AI token.** The daemon keeps the optional AI gateway token in `<config dir>/ai-token` (mode 0600), or reads env `PORTYX_AI_TOKEN`. The dashboard never holds it. The browser calls the daemon proxy at `/api/ai/v1/chat/completions`, and the daemon adds the `Authorization` header. The token never appears in `config.json`, an export, a backup, a log line or any response. `GET /api/ai/status` only says whether a token is set. The proxy removes any `Authorization` and `Cookie` header from the browser request, forwards only `chat/completions`, limits the body to 1 MB and accepts only `https:` upstream URLs, or `http:` on this Mac only.
- **Outbound fetches (SSRF).** The daemon fetches shortcut pages and favicons only over `http:` and `https:`. It follows up to 3 redirects. It never follows a redirect to a private address on another origin. SVG favicons are never cached or served (the daemon requests the URL, then drops an SVG by its content type), because an SVG can carry script. A shortcut that points to a local or private address gets a title and icon fetch only when you created or edited it in the dashboard or through the API during the current daemon run. A shortcut that came from an import, a restore, a hand edit of `config.json` or an earlier run is fetched only when its host is public.
- **Body size.** A write to `/api` is limited to 256 KB (413 above). The config import and the AI proxy have their own limit of 1 MB.
- **Private files.** The data files (config, to-dos, AI token, backups) are written with mode 0600.
- **Import and restore.** Importing a config file never takes the AI gateway address or the folder paths (wallpaper folder, backup folder) from the file. It keeps your own current values for all three. A restore keeps the 2 folder paths too. A restore takes the gateway address from the backup only when it is empty or an http(s) URL on this Mac (host 127.x, localhost or [::1]). The backup folder can be shared or synced, so any other gateway address is ignored. The restore then keeps your current gateway and returns the note `gateway_not_restored`. Backups never hold the AI token, so the dashboard tells you to reconnect it. A crafted file cannot redirect your prompts or point the daemon at another folder.
- **The rice bundle (widgets and theme).** An export and a backup carry `theme.css` and the widget files (`tile.tsx`, `widget.json`) of your rice folder. They never carry the generated guides or any other file. The daemon reads only regular files inside the rice folder, and skips a link that leads outside it. An import or restore checks every path before it writes anything: only `theme.css` and `widgets/<id>/tile.tsx` or `widgets/<id>/widget.json` are allowed. A `..` path, an absolute path, any other file, a duplicate, a file over its limit, a total over 2 MB and text that is not UTF-8 refuse the whole file. The daemon writes each file by temp file and rename, and refuses to write through a link.
- **Widgets arrive switched off.** A widget is code that runs in the dashboard page. A backup folder can be shared or synced, so a planted backup must not be able to run code. Every widget in an imported or restored bundle is added to `settings.disabledWidgets`, and the answer lists it in `widgetsOff` with the note `widgets_off`. A widget that already exists here and is replaced by the bundle also goes off. You turn each widget on in Settings, after you have looked at it.
- **Untrusted input.** Ports, app names, URLs, folder paths and imported config files are validated before the daemon uses them. Wallpaper files are served only from the folder you picked, never through `..` or a symlink out of it.

## Known limits

These are documented, not hidden:

- Weather location lookups call outside services. Place search (when you press Search in Settings or the welcome card) sends the text you typed to the Open-Meteo geocoding service. IP auto-detect sends a request to `ipwho.is`, which sees your public IP address. IP auto-detect is off by default. "Detect my location" sends one request per click. Only the Settings toggle repeats it, once at each daemon start. Stored coordinates are rounded to 2 decimals.
- The favicon fetch resolves a host name to check that it is a public address, then fetches it, and the fetch resolves the name again. A DNS-rebinding server can answer differently the second time (a race). So a hostile shortcut URL could, in theory, make the daemon fetch one page from a private address on your network. The only parts that come back to you are the page title and an image. This gap is not closed yet.
- A request with no `Origin` header (for example `curl` from your own Terminal) is allowed. Any program already running on your Mac can therefore use the API. The Host check and the browser checks on `/api/*` (`Sec-Fetch-Site`, `Origin`, content type) stop websites, not local programs.
- The daemon has no password. It trusts every program that runs as you on this Mac.
- The opt-in Claude Code gateway sends your AI prompts to Anthropic. Its binary is built from third-party source, pinned to one commit.
