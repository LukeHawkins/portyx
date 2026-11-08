# Build portyx from source

Use this route to change the code of portyx itself, add a built-in tile, or run a branch. You do not need it for a theme or a widget: your AI writes those in `~/.config/portyx`. For normal use, [install with Homebrew](install.md).

## You need

- macOS, Terminal and [Homebrew](https://brew.sh).
- Git. If macOS asks to install developer tools when you first run `git`, click **Install**, wait, then run the block again.

## Install

```bash
brew install oven-sh/bun/bun media-control    # Bun runs the build. media-control reads Now Playing.
git clone https://github.com/LukeHawkins/portyx.git
cd portyx
bun install
bash ops/install.sh                           # build, install and start
sleep 3 && curl -s -o /dev/null -w '%{http_code}\n' http://localhost:5050/
```

The last line prints `200` when portyx runs. `000` means it is not running yet: see the [FAQ](faq.md).

`ops/install.sh` asks no questions and you can run it again at any time. It is about 190 lines of shell, so you can read it first. `bash ops/install.sh --dry-run` shows what it would do and changes nothing.

There are no tagged releases for the source route. To pin a version, run `git checkout <commit>` before `bun install`.

## What the script writes

- 1 file in `~/Library/LaunchAgents/` that starts portyx at login and restarts it if it stops. A second file appears only if you set up the Claude Code gateway.
- Logs in `~/Library/Logs/portyx/`.
- The `portyx` program in `~/.local/bin/` (set `PORTYX_BIN_DIR` to use another folder). If that folder is not on your `PATH`, the script prints a hint.

Then set your Safari homepage and allow Reminders. The steps are in the [install guide](install.md#make-it-your-safari-new-tab).

## Develop

```bash
bun run dev        # live reload. Open http://localhost:37293
bun run typecheck
bun run test
```

Rules for people and AI agents are in [`AGENTS.md`](../AGENTS.md). Commands are in [`.claude/COMMANDS.md`](../.claude/COMMANDS.md). To send a change back, see [Contributing](contributing.md).

## Homebrew and source on one Mac

Both use port 5050. Run only one. To switch to your source build, run `brew services stop portyx`, then `bash ops/install.sh`. Your config and theme files stay the same.

## Update

```bash
cd portyx && git pull && bun install && bash ops/install.sh
```

## Uninstall

```bash
bash ops/uninstall.sh --dry-run    # list what it would remove, change nothing
bash ops/uninstall.sh              # stop the agents, remove plists, the program, logs and cache
```

The script keeps your data (`~/Library/Application Support/portyx/`, `~/.config/portyx/`). To delete it too, run `bash ops/uninstall.sh --purge`. It lists the folders and asks you to type `yes`. It never touches your backup folder.

Then delete the `portyx` folder (this also deletes `.env.local`, if you made one) and set your Safari homepage back.
