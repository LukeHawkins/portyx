# Security

portyx runs a local daemon on your Mac. It listens on `127.0.0.1` only, and it can launch apps and read and write files in its own data folder. So a security bug matters, even though nothing is exposed to the internet.

## Report a problem

Please report a vulnerability privately. Do not open a public issue.

1. Open the repository on GitHub. <!-- REPO URL -->
2. Go to **Security**, then **Report a vulnerability**.
3. Describe what an attacker can do, and the steps to reproduce it.

This is a personal open source project. There is no fixed response time, but every report is read, and a fix is released as soon as it is ready.

## Supported versions

Only the latest `main` gets security fixes.

## What the daemon defends against

- **Other websites.** Every `/api` request must come from a loopback host (`localhost`, `127.0.0.1` or `[::1]`), which blocks DNS rebinding. Write requests from another origin are rejected, and write bodies must be JSON. In production, no CORS header is sent to any other origin.
- **The AI token.** The daemon keeps the optional AI gateway token in `<config dir>/ai-token` (mode 0600), or reads env `PORTYX_AI_TOKEN`. The dashboard never holds it. The browser calls the daemon proxy at `/api/ai/v1/chat/completions`, and the daemon adds the `Authorization` header. The token never appears in `config.json`, an export, a backup, a log line or any response. `GET /api/ai/status` only says whether a token is set. The proxy removes any `Authorization` and `Cookie` header from the browser request, forwards only `chat/completions`, limits the body to 1 MB and accepts only `http:` or `https:` upstream URLs.
- **Untrusted input.** Ports, app names, URLs, folder paths and imported config files are validated before the daemon uses them. Wallpaper files are served only from the folder you picked, never through `..` or a symlink out of it.

## Known limits

These are documented, not hidden:

- On the first start, weather location auto-detect sends a request to an IP lookup service (`ipwho.is`, over HTTPS). That service sees your public IP address. Turn off "Auto-detect from IP" in Settings and set the location by hand to avoid it.
- A request with no `Origin` header (for example `curl` from your own Terminal) is allowed. Any program already running on your Mac can therefore use the API.
