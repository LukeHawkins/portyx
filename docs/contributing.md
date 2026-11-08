# Contributing

portyx is MIT licensed. Fork it, change it, send a pull request.

## Set up

```bash
brew install oven-sh/bun/bun media-control
git clone https://github.com/<your-user>/portyx.git   # your fork
cd portyx
bun install
bun run dev        # live reload: open http://localhost:37293
```

`bun run dev` runs a dev daemon on `:37291` and the Vite page on `:37293`. It does not touch the Homebrew service on `:5050`. To keep your own data apart, set `PORTYX_CONFIG_DIR` and `PORTYX_DISABLE_REMINDERS=1`. See [Build from source](install-from-source.md) for the full route.

## Before you open a pull request

```bash
bun run typecheck
bun run test
```

Both must pass. The [CI workflow](../.github/workflows/ci.yml) runs the same two commands on every push to `main` and every pull request. Use `bun run test`, not raw `bun test`: the raw command cannot resolve the path aliases. Lint only the files you changed: `./node_modules/.bin/biome check --write <files>`.

## Rules

- The code rules are in [`CLAUDE.md`](../CLAUDE.md) and [`.claude/CONVENTIONS.md`](../.claude/CONVENTIONS.md). They apply to people and to AI agents.
- Write a short imperative commit message, for example `Add a launchd plist for the daemon`. Use no `feat:` or `chore:` prefix.
- A change to the architecture, the files or the data flow updates the matching doc in the same commit. A change to the look also updates [`DESIGN.md`](../DESIGN.md).
- Tests inject fakes. No test calls the network.
- Never commit a secret. Keys go in `.env.local`, which git ignores.
- A new outside request needs an entry in [Privacy](privacy.md) and in [`SECURITY.md`](../SECURITY.md).

## Share a theme

[`examples/themes`](../examples/themes/README.md) is open to contributions. Add one folder with one `theme.css`, and one row and one prompt line in that folder's README. The theme must look right in the dark and the light mode, with text contrast at 4.5:1 or better.

## Share a widget

[`examples/widgets`](../examples/widgets/README.md) is open to contributions. Add one folder with `tile.tsx` and `widget.json`, and one row and one prompt line in that folder's README. The widget must use theme tokens only, pass `portyx check`, and list every outside host in `hosts`. It must not hold a key or a secret.

## Where to start

Found a bug or have an idea? Open an issue on the [issue tracker](https://github.com/LukeHawkins/portyx/issues).

- [`ARCHITECTURE.md`](../ARCHITECTURE.md): how the daemon and the page fit together.
- [`AGENTS.md`](../AGENTS.md): the rules and the steps for an AI that edits the code, including how to add a built-in tile. Widgets for a user live in the rice folder instead: see [Widgets](customise.md#4-widgets).
- [`.claude/TESTING.md`](../.claude/TESTING.md): how the tests work.
- [`DEVOPS.md`](../DEVOPS.md): the build, the launch agents and the release.
- Report a security problem privately. See [`SECURITY.md`](../SECURITY.md).
