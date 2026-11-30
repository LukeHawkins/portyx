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

- **Other websites.** The Host check applies to every request, including the dashboard pages. The `Host` must be a loopback host (`localhost`, `127.0.0.1` or `[::1]`). This blocks DNS rebinding. The other browser rules apply to `/api/*` and to `/widgets/*` (the widget frames). A link from another site can still load the dashboard page. It cannot read or write the API or load a widget frame. One path is exempt: see [The runtime asset](#the-runtime-asset-the-one-cross-site-path). These rules are: a browser request marked cross-site by `Sec-Fetch-Site` is rejected, and a same-site request is rejected in production. A write request (POST, PUT, PATCH, DELETE) that has an `Origin` header must come from the daemon's own address. A write with a body must send `application/json`. In production, no CORS header is sent to any other origin.
- **Framing and scripts.** Every response, API responses included, carries `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `Cross-Origin-Resource-Policy: same-origin`, so another page cannot embed the dashboard. Two widget routes set their own values (see [What a widget can and cannot do](#what-a-widget-can-and-cannot-do)). Every dashboard page response (not an `/api/*` response) also carries a Content-Security-Policy with `frame-ancestors 'none'`. The CSP limits where the page loads scripts, styles, fonts and images from: only its own origin (images may also be `data:` or `blob:`). The page may frame only its own origin (`frame-src 'self'`), which is the widget frames.
- **The AI token.** The daemon keeps the optional AI gateway token in `<config dir>/ai-token` (mode 0600), or reads env `PORTYX_AI_TOKEN`. The dashboard never holds it. The browser calls the daemon proxy at `/api/ai/v1/chat/completions`, and the daemon adds the `Authorization` header. The token never appears in `config.json`, an export, a backup, a log line or any response. `GET /api/ai/status` only says whether a token is set. The proxy removes any `Authorization` and `Cookie` header from the browser request, forwards only `chat/completions`, limits the body to 1 MB and accepts only `https:` upstream URLs, or `http:` on this Mac only.
- **Update check.** Once a day the daemon sends one anonymous `GET` to `https://api.github.com/repos/LukeHawkins/portyx/releases/latest` (no cookie, no auth, a 10 second timeout, no redirect). It reads the version and the release link and nothing else. It never downloads or runs anything. Turn it off with `settings.updateCheck` or `PORTYX_UPDATE_CHECK=off`.
- **Outbound fetches (SSRF).** The daemon fetches shortcut pages and favicons only over `http:` and `https:`. It follows up to 3 redirects. It never follows a redirect to a private address on another origin. SVG favicons are never cached or served (the daemon requests the URL, then drops an SVG by its content type), because an SVG can carry script. A shortcut that points to a local or private address gets a title and icon fetch only when you created or edited it in the dashboard or through the API during the current daemon run. A shortcut that came from an import, a restore, a hand edit of `config.json` or an earlier run is fetched only when its host is public.
- **Body size.** A write to `/api` is limited to 256 KB (413 above). The AI proxy has its own limit of 1 MB. The config import has its own limit of 16 MB, because it can carry the rice bundle.
- **Private files.** The data files (config, to-dos, AI token, backups) are written with mode 0600.
- **Import and restore.** Importing a config file never takes the AI gateway address or the folder paths (wallpaper folder, backup folder) from the file. It keeps your own current values for all three. A restore keeps the 2 folder paths too. A restore takes the gateway address from the backup only when it is empty or an http(s) URL on this Mac (host 127.x, localhost or [::1]). The backup folder can be shared or synced, so any other gateway address is ignored. The restore then keeps your current gateway and returns the note `gateway_not_restored`. Backups never hold the AI token, so the dashboard tells you to reconnect it. A crafted file cannot redirect your prompts or point the daemon at another folder.
- **The rice bundle (widgets and theme).** An export and a backup carry `theme.css` and the widget files (`tile.tsx`, `widget.json`) of your rice folder. They never carry the generated guides or any other file. The daemon reads only regular files inside the rice folder, and skips a link that leads outside it. An import or restore checks every path before it writes anything: only `theme.css` and `widgets/<id>/tile.tsx` or `widgets/<id>/widget.json` are allowed. A `..` path, an absolute path, any other file, a duplicate, a file over its limit, a total over 2 MB and text that is not UTF-8 refuse the whole file. The daemon writes each file by temp file and rename, and refuses to write through a link. Before it replaces a local rice file that has other content, it copies that file to `<rice>/.replaced/<timestamp>/` (same relative path). The answer lists the files in `replacedFiles`, names the folder in `replacedDir` and holds the note `rice_files_replaced`. So an import or restore never destroys a newer local widget.
- **Widgets arrive switched off.** A widget is code. It runs in a sandbox, but a backup folder can be shared or synced, so a planted backup must not be able to run code. Every widget in an imported or restored bundle is added to `settings.disabledWidgets`, and the answer lists it in `widgetsOff` with the note `widgets_off`. A widget that already exists here and is replaced by the bundle also goes off. You turn each widget on in Settings, after you have looked at it.
- **Switched-off widgets stay off.** An import or restore joins the lists: the new `disabledWidgets` holds this Mac's list, the list in the file and the arriving ids. It never drops an id from this Mac's own list, so an import cannot turn on a widget that you switched off. The daemon drops an id from the file when no widget folder with that name exists on this Mac and none arrives. The list keeps every id of a widget folder on disk, also past the 24 widgets that load, up to 96 ids (4 times the widget limit), so a widget that loads later stays off. When the rice folder cannot be read (it is missing, or `widgets/` is a link), the daemon prunes nothing. A config `PATCH` that sets `disabledWidgets` drops ids of widgets that are not on disk, so a stale id does not fill the limit, and it also prunes nothing when the rice folder cannot be read.
- **A theme from a file is held, not applied.** A theme can change how the dashboard looks, for example hide the widget switches. So an imported or restored `theme.css` is written as `theme.incoming.css` and is not active. The answer has `themeIncoming: true` and the note `theme_incoming`, and `GET /api/theme` has `incoming: true`. You choose: `POST /api/theme/incoming/accept` copies your current `theme.css` to `.replaced/` and makes the incoming theme the theme, and `POST /api/theme/incoming/discard` deletes it. Both are writes, so the browser rules above apply. A theme in the file that has the same text as your `theme.css` is not held. Accept refuses with 409 when `theme.css` is a link (a dotfile manager owns it), when `.replaced` is a link or not a folder, and when `theme.incoming.css` is a link (the daemon never uses a link as a theme). Discard removes a `theme.incoming.css` link itself and never what it points to, and an import replaces such a link with a file. An export never includes `theme.incoming.css` or `.replaced/`.
- **Widget fetch proxy.** A widget reads outside data only through `GET /api/widgets/<id>/fetch?url=<https url>`. The rules: the widget must be on, and the URL host must be in the `hosts` list of its manifest (exact match, no wildcard). The URL must be `https:`, with no user name or password and no custom port. The daemon resolves the host and refuses it when any address is not public. It follows a redirect only on the same origin, and checks each address again. It sends no cookie and no `Authorization` header from the browser or from the user, only `accept` and `user-agent`. The call is GET only. The answer is JSON or text, at most 1 MB, with a 10 second timeout, and text goes back as `text/plain`. Each widget has a request rate limit (a burst of 4, then one call every 5 seconds), and all widgets together run at most 8 calls at once. A call over the 8 waits up to 5 seconds for a free slot. Over a limit, or after that wait, the daemon answers 429 with the code `rate_limited`. A 429 from the outside server goes back with its `Retry-After` value.
- **Untrusted input.** Ports, app names, URLs, folder paths and imported config files are validated before the daemon uses them. Wallpaper files are served only from the folder you picked, never through `..` or a symlink out of it.

## What a widget can and cannot do

A widget is code that you chose to run. Since the widget sandbox, every widget runs in its own sandboxed frame, not in the dashboard page. Read a widget before you switch it on, and trust only your own widgets and widgets from a source you know. The sandbox limits the damage of a widget. It does not make unknown code safe to run.

### The sandbox model

- **One frame for each widget.** The dashboard shows a widget in an `iframe` with `sandbox="allow-scripts"` and no other flag. There is no `allow-same-origin`, so the frame has an opaque origin. There is no `allow-popups`, `allow-forms`, `allow-top-navigation` or `allow-downloads`. The page policy adds `frame-src 'self'` only. This also stops a frame from navigating itself to another origin, also with a meta refresh (verified in WebKit).
- **The frame document.** The daemon serves it at `/widgets/<id>/frame`. It holds the widget script inline and loads one external script, the runtime. The runtime is a small React-compatible library (Preact through `preact/compat`) and the widget kit.
- **A strict Content-Security-Policy for each frame.** `default-src 'none'`. `script-src` allows the runtime URL and the inline widget by hash, and nothing else. `style-src` allows the base style by hash. `img-src data: blob:`. `connect-src 'none'`. `font-src 'none'`. `frame-ancestors 'self'`, `base-uri 'none'` and `form-action 'none'`. The route also sends `X-Frame-Options: SAMEORIGIN`, because the dashboard must frame it. Every other response keeps `DENY`.
- **An unknown, switched-off or failed widget has no frame.** The route answers 404.

### What a widget cannot do

- It cannot read or change the dashboard page. It cannot draw outside its own tile.
- It cannot read or write the page storage, the cookies or the settings. `localStorage` is not available to it.
- It cannot call the local API (`/api/*`), the AI proxy or the AI token. It cannot launch an app, switch another widget on or run an import.
- It cannot read or change another widget. Each frame has its own opaque origin.
- It cannot use the network directly. `connect-src 'none'` blocks `fetch`, `XMLHttpRequest`, WebSocket and EventSource.
- It cannot load a remote image, font or script. Only `data:` and `blob:` images load.
- It cannot open a window, submit a form, download a file or load a URL of its choice in the dashboard tab.

### What a widget can do

- Run its own code in its frame, and use the CPU. A loop that never ends freezes the whole dashboard tab while it runs (see "Limits of the sandbox").
- Draw anything inside its own tile, for example text that asks for a password. The tile header comes from the dashboard. A widget can imitate other things inside its body.
- Read data through the proxy, from the hosts in its manifest `hosts` only. The proxy rules are in "Widget fetch proxy" above. The host in `hosts` sees every URL the widget asks for, so a widget can send data to a host that it lists. A widget holds only its own source, the data it read and the theme values, so there is little to send.
- Ask the page for its content height, so the tile can fit the content.
- Ask the page to open an `http` or `https` link in a new tab. The page opens the link only when the click was inside that widget's own frame. It opens at most 1 tab for each click. It opens the tab with `noopener` and `noreferrer`. The kit `List` does this for an item with an `href`.
- Receive the theme tokens: a fixed list of computed values (colours, radius, fonts) and the light or dark scheme. It also learns whether the tab is hidden, its own id and its own title.

### The bridge

A frame talks to the dashboard page only through `postMessage`. A frame sends 4 message types: `ready`, `fetch`, `resize` and `open`. The page sends 4: `init`, `tokens`, `visibility` and `fetch-result`. The page limits a frame: it ignores a repeated `ready`, applies at most 1 `resize` for each animation frame, and rate limits `fetch` messages (the answer is 429 `rate_limited`).

- The page counts a message only from the window of a registered widget frame. The message origin must be `null` (an opaque origin).
- The widget id comes from the registered frame, never from the message. A frame can act only for its own id: its `fetch` goes to `/api/widgets/<that id>/fetch`.
- The page checks every field. A URL must be a string of at most 2048 characters. A height is a finite number, capped at 20000 pixels. A frame may have at most 8 `fetch` requests open at once.
- The page makes the proxy call for the frame, so every proxy rule applies.

### The runtime asset: the one cross-site path

A sandboxed frame has an opaque origin, so the browser marks its request for the runtime script as cross-site (`Sec-Fetch-Site: cross-site`). The request guard refuses cross-site requests to `/widgets/*`. So it exempts one exact path: `GET` and `HEAD` of `/widgets/runtime.js`. The Host check still applies to it. The route sends `Cross-Origin-Resource-Policy: cross-origin`, so the frame can load it.

The route answers 404 when widgets are off (`PORTYX_WIDGETS=off`). This is safe because the runtime file holds no user data. It is the same build output for every user and every widget. It is not a widget, and it reads nothing from your files. The cost is one fact: any website can load it. So a website can detect that portyx runs on that port, and which build. Every other path under `/widgets/`, the frame documents included, keeps the cross-site rule. A frame document holds user code, so another site cannot load it.

The runtime URL carries a content hash (`?v=`), and the daemon sends it with a one-year immutable cache. A frame document is also cached for 1 year for each `v`. The `v` value is a hash of the whole frame document, so it changes when the widget, the runtime, the frame template, the style or the title changes. A request with a `v` that is not current gets `no-store`. The CSP names the runtime path without the query, because a CSP source cannot carry a query.

### Limits of the sandbox

- A widget can still send small amounts of data to any host. The CSP does not cover these ways in WebKit, and `webrtc 'block'` is not supported:
  - WebRTC STUN and TURN (UDP, with data in host names or user names).
  - `<link rel=preconnect>` and `<link rel=dns-prefetch>` (a DNS lookup of any name, and a TCP connect to any host and port).
  - The runtime removes these APIs as a best effort. A determined widget can get round that, for example with a child `about:blank` frame. A widget holds no page data, no storage, no token and no cookie. It holds only its own source, the data it read and the theme values.
- A widget can move the dashboard tab back or forward in its history (`history.back()`, `history.go()`), without a click. The runtime blocks this as a best effort. A widget cannot load a URL of its choice in the tab.
- A widget that loops freezes the whole dashboard tab while it runs, because in WebKit the frames share the thread of the page. To recover, set `PORTYX_WIDGETS=off`, add the id to `disabledWidgets` in `config.json`, or delete the widget folder.
- A widget can count the widget frames, and can post messages to their windows. It cannot read them, navigate them or speak for their id. The bridge of a frame ignores a message that is not from the page.
- The compiled widget holds no folder path and no user name. The daemon refuses an import with attributes (`with { type: ... }` or `assert { ... }`), on every specifier, and every dynamic `import()`. The check runs in linear time, so a crafted file cannot stall the daemon.
- A widget can use the CPU and memory of your browser. The sandbox does not cap them.
- A widget can mislead you inside its tile. Look at a widget before you switch it on.
- The browser enforces the sandbox. A browser bug could break it.
- The widget source and the data it reads are visible to the widget. Do not write a secret in a widget.

### An imported widget still starts off

A widget that arrives by import or restore starts switched off (see "Widgets arrive switched off" above). The sandbox is a second layer, not a reason to skip that step. You turn each widget on in Settings > Widgets after you look at it.

### Secrets

Widget sources travel in exports and in backups. If you write an API key or another secret in a widget source, the key goes into every export and every backup file, and into a backup folder that is shared or synced. Keep secrets out of widget files.

On a managed Mac, set `PORTYX_WIDGETS=off` for the daemon: no widget is compiled, served or run, whatever the switches, backups or imports say (see `DEVOPS.md`).

## Check it yourself

Run these in Terminal while portyx runs. None of them changes anything.

- `lsof -nP -iTCP -sTCP:LISTEN | grep portyx` shows one line, `127.0.0.1:5050 (LISTEN)`. portyx listens on this Mac only, never on `*` or a network address.
- `lsof -nP -a -p "$(pgrep -x portyx)" -i` lists every connection the daemon has open at that moment.
- `brew services list` shows the `portyx` service and the file that starts it.
- `portyx doctor` prints the version, the folders portyx uses, and whether widgets are on.
- In Safari, open Develop > Show Web Inspector on the dashboard. Each widget is an `<iframe sandbox="allow-scripts">`.

## Known limits

These are documented, not hidden:

- Weather location lookups call outside services. Place search (when you press Search in Settings or the welcome card) sends the text you typed to the Open-Meteo geocoding service. IP auto-detect sends a request to `ipwho.is`, which sees your public IP address. IP auto-detect is off by default. "Detect my location" sends one request per click. Only the Settings toggle repeats it, once at each daemon start. Stored coordinates are rounded to 2 decimals.
- The favicon fetch resolves a host name to check that it is a public address, then fetches it, and the fetch resolves the name again. A DNS-rebinding server can answer differently the second time (a race). So a hostile shortcut URL could, in theory, make the daemon fetch one page from a private address on your network. The only parts that come back to you are the page title and an image. This gap is not closed yet.
- The widget proxy has the same race. It resolves the host, checks that every address is public, then fetches, and the fetch resolves the name again. A DNS-rebinding server could answer with a private address the second time. The `https:` rule limits this: the server must show a valid certificate for the host name, and a private address rarely holds one. The race is not closed.
- A request with no `Origin` header (for example `curl` from your own Terminal) is allowed. Any program already running on your Mac can therefore use the API. The Host check and the browser checks on `/api/*` (`Sec-Fetch-Site`, `Origin`, content type) stop websites, not local programs.
- The daemon has no password. It trusts every program that runs as you on this Mac.
- The opt-in Claude Code gateway sends your AI prompts to Anthropic. Its binary is built from third-party source, pinned to one commit.
