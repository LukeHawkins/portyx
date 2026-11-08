# Install portyx

portyx installs with Homebrew. It takes about 2 minutes. You need Terminal. It is free.

## You need

**An Apple silicon Mac on macOS 13 (Ventura) or later.** To check: open the Apple menu, choose **About This Mac**, and look at **Chip**. It must start with "Apple M". An Intel Mac does not work.

**Terminal.** Press ⌘ Space, type `Terminal` and press Return. You paste the lines below into that window and press Return.

**Homebrew** (the standard Terminal installer for Mac apps). Run `brew --version`. If you see `command not found`, install Homebrew first with the one official line from [brew.sh](https://brew.sh):

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

The Homebrew installer asks for your Mac password once. Follow what it prints, including the "Next steps" lines at the end.

## Install and start

```bash
brew install lukehawkins/tap/portyx
brew services start portyx
```

Open <http://localhost:5050>. You see the dashboard.

The formula comes from the tap [`LukeHawkins/homebrew-tap`](https://github.com/LukeHawkins/homebrew-tap). It installs the prebuilt `portyx` binary from the tagged GitHub release (`portyx-<version>-darwin-arm64.tar.gz`). The formula holds the file's sha256, and Homebrew checks it. The release workflow builds the file. Nothing builds on your Mac, and the binary needs no Bun at run time. The binary is signed ad hoc, not with a Developer ID, and it is not notarised yet. A Homebrew download has no quarantine flag, so macOS runs it without a Gatekeeper prompt (see DEVOPS.md). Check it yourself: run `shasum -a 256` on the release file and compare it with the release page. The formula has one dependency, `media-control`, for the Now Playing tile.

## What it installs

| What | Where |
|---|---|
| The program | `$(brew --prefix)/bin/portyx` |
| A background helper (a launchd agent) | Written by `brew services` into `~/Library/LaunchAgents`. Homebrew's label for it is `homebrew.mxcl.portyx`. It starts at every login and restarts if it stops. |
| A port | `5050` on `127.0.0.1` only. Other devices cannot reach it. |
| Your data | `~/Library/Application Support/portyx/` |
| Your look and widgets | `~/.config/portyx/` (made by you, by `portyx init`, or by the "Open folder" button) |
| A log | `$(brew --prefix)/var/log/portyx.log` |

One permission prompt: macOS asks if portyx may control Reminders. It can ask again after an update, because each release is a new build. It asks for no admin password, no Full Disk Access and no Accessibility access. On a managed Mac, Homebrew and a third-party tap may be blocked. Ask your admin. There is no installer package for MDM.

## Make it your Safari new tab

You do this by hand. Safari does not let a program change it.

1. Open Safari, then **Settings**, then **General**.
2. Set **Homepage** to `http://localhost:5050`.
3. Set **New windows open with** to **Homepage**.
4. Set **New tabs open with** to **Homepage**.
5. Press ⌘T. You see portyx.

On the first visit a welcome card asks for your name, your city and a background. You can skip it.

## Other browsers

portyx is a web page at `http://localhost:5050`, so any browser can use it as its homepage. Safari can also open it in every new tab.

- **Chrome, Edge and Brave.** Open Settings, then **On startup**, then **Open a specific page**. Add `http://localhost:5050`. You can also show the Home button and set its page to the same address. A new tab there still shows the browser's own page.
- **Firefox.** Open Settings, then **Home**. Set **Homepage and new windows** to **Custom URLs** and enter the address. A new tab still shows Firefox Home.
- **Arc.** Pin `http://localhost:5050` as a tab.

Menu names change between browser versions. If a step does not match, search your browser's help for "set startup page".

## Allow Reminders (once)

The first time portyx syncs your to-dos, macOS asks if it can control Reminders. Click **OK**.

If you say no, the to-do list still works. It only does not sync to Reminders. To change the choice later, open System Settings > Privacy & Security > Automation.

## Check it

```bash
portyx doctor
```

It reads your setup and changes nothing. It checks `media-control`, your data folder, your theme folder, whether portyx answers on its port, and your Safari homepage.

## Update

```bash
portyx update
```

It prints `brew update && brew upgrade portyx && brew services restart portyx` and asks before it runs it.

## Stop or uninstall

To remove the program and keep your data:

```bash
brew services stop portyx && brew uninstall portyx
```

To remove everything, including your data, theme, cache and log, run this instead. It deletes those folders:

```bash
brew services stop portyx && brew uninstall portyx && rm -rf ~/Library/Application\ Support/portyx ~/.config/portyx ~/Library/Caches/portyx "$(brew --prefix)/var/log/portyx.log"
```

- `brew services stop` unloads the launch agent and removes its file, `~/Library/LaunchAgents/homebrew.mxcl.portyx.plist`. If you still see that file, delete it.
- `brew uninstall` removes the program and its `portyx` link.
- macOS keeps the Reminders permission. Remove it in System Settings > Privacy & Security > Automation.
- Your backup folder is never touched. Set your Safari homepage back.

## Where things are

| What | Where |
|---|---|
| Log | `$(brew --prefix)/var/log/portyx.log` |
| Your data | `~/Library/Application Support/portyx/` |
| Your theme and widgets | `~/.config/portyx/theme.css` and `~/.config/portyx/widgets/` |

The log grows slowly and nothing rotates it. To empty it: `: > "$(brew --prefix)/var/log/portyx.log"`.

## Other ways to install

- [Build from source](install-from-source.md), if you want to change the code.
- Something wrong? See the [FAQ](faq.md).
