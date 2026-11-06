# How portyx compares

portyx does one thing that the others do not. It lives in your browser tab and it can see your Mac.

## Start-page extensions (Bonjourr, Tabliss, Momentum)

They live inside the browser. They cannot see your Mac. portyx can show which servers are up, what plays and your Reminders. It can also open Mac apps.

## Raycast

Raycast waits for a hotkey. portyx is already there in every new tab and window. You see which dev servers are up, what plays and what is on your list, with no keystroke. Use both.

## Self-hosted dashboards (Homepage, Glance, Dashy, Homarr)

They run on a server, often in Docker, and watch a home lab. portyx runs on your Mac and watches your Mac: its ports, its music, its Reminders. Its config is plain files, `~/Library/Application Support/portyx/config.json` and `~/.config/portyx/theme.css`, so you can keep both in git. It cannot run on a Pi or share one setup across devices.

The settings API is plain HTTP on the same Mac. For example, pin a dev server and read the config back:

```bash
curl -s -X POST http://127.0.0.1:5050/api/services -H 'Content-Type: application/json' \
  -d '{"port":3000,"name":"My API"}'
curl -s http://127.0.0.1:5050/api/config
```

The `services` part of `config.json` then holds `{ "id": "...", "port": 3000, "autoDiscovered": false, "name": "My API" }`. [Every field](customise.md#1-edit-files). The helper binds to `127.0.0.1` only, so another device or a reverse proxy cannot reach it.

## What portyx gives up

- It is a localhost web page, not a native app.
- It has no global hotkey and no menu bar icon.
- It needs a small helper in the background.
- It is macOS only, and Apple silicon only for the Homebrew install.

## What portyx adds

- A look you can describe in one sentence to an AI. See [Customise with your AI](with-ai.md).
- Settings that an AI can read and write: one JSON file, a small API and one CSS file.
- Everything stays on your Mac. See [Privacy](privacy.md).
