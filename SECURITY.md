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
- **Untrusted input.** Ports, app names, URLs, folder paths and imported config files are validated before the daemon uses them. Wallpaper files are served only from the folder you picked, never through `..` or a symlink out of it.

## Known limits

These are documented, not hidden:

- The optional AI gateway token is built into the dashboard code at build time. Any program on your Mac that can read `localhost:5050` can read it. Moving it into the daemon is planned.
- On the first start, weather location auto-detect calls an IP lookup service over plain HTTP. Turn off "Auto-detect from IP" in Settings and set the location by hand to avoid it.
- A request with no `Origin` header (for example `curl` from your own Terminal) is allowed. Any program already running on your Mac can therefore use the API.
