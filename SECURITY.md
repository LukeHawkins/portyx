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

- **Other websites.** Every `/api` request must come from a loopback host (`localhost`, `127.0.0.1` or `[::1]`), which blocks DNS rebinding. A request with an `Origin` header must come from the daemon's own address on write methods. The daemon also checks `Sec-Fetch-Site`: a browser request marked cross-site is rejected. Write bodies must be JSON. In production, no CORS header is sent to any other origin. These rules cover the `/api` routes. The static dashboard files hold no private data and have no Host check.
- **Framing and scripts.** Every dashboard page response carries a Content-Security-Policy and anti-framing headers (`frame-ancestors`, `X-Frame-Options`), so another page cannot embed the dashboard. The CSP limits where the page loads scripts, styles, fonts and images from: only its own origin (images may also be `data:` or `blob:`). Every `/api` response carries `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `Cross-Origin-Resource-Policy: same-origin`.
- **The AI token.** The daemon keeps the optional AI gateway token in `<config dir>/ai-token` (mode 0600), or reads env `PORTYX_AI_TOKEN`. The dashboard never holds it. The browser calls the daemon proxy at `/api/ai/v1/chat/completions`, and the daemon adds the `Authorization` header. The token never appears in `config.json`, an export, a backup, a log line or any response. `GET /api/ai/status` only says whether a token is set. The proxy removes any `Authorization` and `Cookie` header from the browser request, forwards only `chat/completions`, limits the body to 1 MB and accepts only `http:` or `https:` upstream URLs.
- **Outbound fetches (SSRF).** The daemon fetches shortcut pages and favicons only over `http:` and `https:`. It follows up to 3 redirects. It never follows a redirect to a private address on another origin. SVG favicons are never fetched or served, because an SVG can carry script.
- **Body size.** A write to `/api` is limited to 256 KB (413 above). The config import and the AI proxy have their own limit of 1 MB.
- **Private files.** The data files (config, to-dos, AI token, backups) are written with mode 0600.
- **Import.** Importing a config file never takes the AI gateway address or the folder paths (wallpaper folder, backup folder) from the file. The import keeps your own folder paths and resets the gateway address to its default (the local gateway). A crafted file cannot redirect your prompts or point the daemon at another folder.
- **Untrusted input.** Ports, app names, URLs, folder paths and imported config files are validated before the daemon uses them. Wallpaper files are served only from the folder you picked, never through `..` or a symlink out of it.

## Known limits

These are documented, not hidden:

- Weather location auto-detect sends a request to an IP lookup service (`ipwho.is`, over HTTPS). That service sees your public IP address. Turn off "Auto-detect from IP" in Settings and set the location by hand to avoid it.
- The favicon fetch resolves a host name to check that it is a public address, then fetches it, and the fetch resolves the name again. A DNS-rebinding server can answer differently the second time (a race). So a hostile shortcut URL could, in theory, make the daemon fetch one page from a private address on your network. The only parts that come back to you are the page title and an image. This gap is not closed yet.
- A request with no `Origin` header (for example `curl` from your own Terminal) is allowed. Any program already running on your Mac can therefore use the API. The Host check and `Sec-Fetch-Site` check stop websites, not local programs.
- The daemon has no password. It trusts every program that runs as you on this Mac.
- The opt-in Claude Code gateway sends your AI prompts to Anthropic. Its binary is built from third-party source, pinned to one commit.
