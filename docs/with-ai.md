# Customise portyx with your AI

portyx has no theme store. It has your AI. You describe the result. The AI writes the file. portyx shows it at once.

portyx has no AI inside. Your AI works from outside, on your own files. Use any AI: Claude Code, Codex, Cursor, Gemini CLI, ChatGPT or another.

Your AI can also write new tiles for you. A tile is one folder in `~/.config/portyx/widgets/`. [Widget prompts](#widget-prompts) shows how.

<p align="center">
  <img src="screenshots/widget-prompt.jpg" width="800" alt="A chat prompt saying 'Make me a tile with the Bitcoin price' next to the tile it made">
</p>

<p align="center">
  <img src="screenshots/ai-prompt.jpg" width="800" alt="A chat prompt saying 'Make my new tab look like an old terminal' next to the terminal theme it produced">
</p>

## 1. Pick your route

| Your AI | What it can do | Start with |
|---|---|---|
| **An agent with file access** (Claude Code, Codex, Cursor, Gemini CLI) | Write `theme.css` and widget folders, call the settings API | The setup prompt in step 2 |
| **A chat only** (ChatGPT in a browser) | Write the text of `theme.css`, or of a widget. You save the files. | The chat prompt in step 3 |

What an AI can change:

| You say | Your AI changes | Where |
|---|---|---|
| "Make my homepage look like an old terminal." | Colours, fonts, glow, corners | `~/.config/portyx/theme.css` |
| "Make the clock bigger." | The clock size | `theme.css` |
| "Hide the weather tile." | A tile | `theme.css` |
| "Add my 5 work links." | Shortcuts in a "Work" category | The settings API |
| "Tab to search first." | The keyboard order | The settings API |
| "Use the photos in `~/Pictures/wallpapers`." | The image folder | The settings API |
| "Make me a tile that shows the price of one coin." | A new tile (a widget) | `~/.config/portyx/widgets/<id>/` |
| "Replace the clock with my own face." or "Replace Now Playing with a focus timer." | A built-in tile, the clock included | `~/.config/portyx/widgets/<id>/` |

## 2. Paste the setup prompt (agents)

```text
I use portyx, a local new-tab dashboard on my Mac. Help me customise it.

First read this guide in full:
https://raw.githubusercontent.com/LukeHawkins/portyx/main/docs/customise.md

Rules:
- Look and style: write only ~/.config/portyx/theme.css. Create the folder with mkdir -p if it is missing.
- New tiles: first read ~/.config/portyx/AGENTS.md (run `portyx init` if it is missing). Write only inside ~/.config/portyx/widgets/<id>/. A widget runs in a sandbox: no network (use useFetchJson), no remote images, no localStorage. Run `portyx check` and make it pass.
- Settings, shortcuts and pinned servers: use PATCH, POST or GET on http://127.0.0.1:5050/api/config (and /api/shortcuts, /api/services). Send Content-Type: application/json.
- Do not edit any other file on my Mac.
- Do not add a widget that reads a web address I did not ask for.
- Do not put a token or a secret in a command.
- Before a change, tell me what you will change in one line. After it, read the result back to confirm.
- Tell me how to undo each change.

My first request: <say what you want>
```

**Cursor and similar editors.** Open the folder `~/.config/portyx` as a workspace. The agent then sees `theme.css` and your diffs. To get history, make that folder a git repo once: `cd ~/.config/portyx && git init`, then commit before each big change. The folder also holds the generated `AGENTS.md`, so the agent learns how to write widgets with no extra prompt. For a change to portyx itself, open a clone of the repo and let the agent read [`AGENTS.md`](../AGENTS.md).

## 3. Paste the chat prompt (chat only)

Do not paste the whole of [`customise.md`](customise.md). It is long. Paste only the [Theming section](customise.md#3-theming): from the heading `## 3. Theming` to just before `## 4. Widgets`. Then write:

```text
Above is the guide for the portyx theme file. Write one complete theme.css for me.
It must work in the dark and the light theme (put light values under :root.light).
Use only fonts that are already on a Mac. No remote fonts, images or @import.
Keep text contrast at 4.5:1 or better.
The look I want: <describe it>
```

Save the reply with no Terminal:

1. Open the portyx dashboard. Click the gear icon, then **Background**.
2. Click **Open folder**. Finder opens `~/.config/portyx`. portyx makes the folder first if it is missing.
3. Make a plain-text file named `theme.css` in that folder and paste the CSS from the reply. TextEdit saves rich text by default, so choose **Format > Make Plain Text** before you save, and check that the name is `theme.css`, not `theme.css.txt`. Any code editor saves plain text and avoids the trap.
4. Look at your tab. It updates by itself. Settings > Background shows "Custom theme: active".

<p align="center">
  <img src="screenshots/settings-background.jpg" width="560" alt="Settings, Background: gradients, colours, image folder thumbnails and the Open folder button">
</p>

If you like Terminal, one line does the same. Copy the CSS, then run `mkdir -p ~/.config/portyx && pbpaste > ~/.config/portyx/theme.css`. This replaces an existing `theme.css`.

A chat cannot call your settings API. For shortcuts and other settings, ask it for a `curl` command, read it, then paste it into Terminal. Or use Settings in the dashboard.

A chat can write a widget too. Paste the [Widgets section](customise.md#4-widgets), or the generated `AGENTS.md` from the rice folder, and ask for `tile.tsx` and `widget.json`. Run `portyx widget new <id>` in Terminal, then paste each reply into the file of the same name in `~/.config/portyx/widgets/<id>/`. Run `portyx check` to test them.

## 4. Prompts to copy

Add each one after the setup prompt.

### The seven example themes

Each is one `theme.css` file in [`examples/themes`](../examples/themes/README.md). Each was made by an AI from [`customise.md`](customise.md) alone.

| Theme | Prompt |
|---|---|
| terminal | "Make my portyx homepage look like a green terminal. Use monospace, green on near-black and crisp corners." |
| paper | "Make my portyx homepage look like a warm editorial page. Use ink on cream and serif accents." |
| neon | "Make my portyx homepage a synthwave dusk. Use magenta and cyan glow." |
| arctic | "Make my portyx homepage calm and cool. Use frosted blue-grey and light glass." |
| mono | "Make my portyx homepage stark and brutalist. Use black and white, hard square edges, no glass and no blur." |
| sunset | "Make my portyx homepage look like the 1970s. Use burnt orange, cream and brown, with rounded shapes." |
| forest | "Make my portyx homepage calm and green. Use sage and forest green with soft glass. It must look right in both light and dark mode." |

### Look

- `Make the tiles flatter: no blur, a thin border, a smaller corner radius. Keep it readable in light and dark.`
- `Make the clock much larger.` (The AI should use the [clock recipe](customise.md#make-the-clock-bigger).)
- `Make a calm green theme. It must work in light and dark.`
- `Increase the gap between tiles and the padding around the page.`
- `Move the weather tile into the left rail.` ([Move a tile](customise.md#move-a-tile))
- `Hide the weather tile and the Now Playing tile.` ([Hide a tile](customise.md#hide-a-tile))
- `Show only the clock and the search bar.`
- `Swap the left and right columns.` ([Move a tile](customise.md#move-a-tile))
- `Move the weather tile.` The AI must ask you where it should go, then use the [column recipe](customise.md#move-a-tile).

### Content and settings

- `Add these 5 links to a category called Work: <your 5 addresses>.` The AI must ask you for the addresses. ([Recipe](customise.md#add-several-shortcuts-in-one-category))
- `Pin the server on port 3000 as "My API" in a group called Work.`
- `Pin MDN to Quick Launch.`
- `Set the background to the aurora gradient.`
- `Use the images in ~/Pictures/wallpapers as my background. List the files first, then pick the one called mountain.jpg.`
- `Set my location to Prague and turn the IP lookup off.`
- `Make Tab go to search first, then shortcuts, then the controls.`
- `Turn on automatic backup to a folder called portyx-backup in iCloud Drive.`

### Widget prompts

You need no clone. Open `~/.config/portyx` in your AI tool first. The AI reads `AGENTS.md` there. A prompt can be this short:

- `Make me a tile that shows the Bitcoin price.`
- `Make me a tile that shows the Ethereum price in euros, with the 24 hour change. Put it in the right column.`
- `Make me a tile that counts the days until my trip on 12 February 2027. Put it in the left column.`
- `Replace the Now Playing tile with a calm 25 minute focus timer.`
- `Replace the clock face with a big analogue-style clock that uses my theme colours.`
- `Make the Bitcoin tile taller, and put it first on a phone.` (This is a `theme.css` change on `.tile-widget-<id>`.)

The flow, with no restart:
1. You ask for a tile.
2. The AI asks for facts it needs, such as the coin, the currency or the date. It must not invent a web address.
3. The AI writes `widgets/<id>/tile.tsx` and `widgets/<id>/widget.json`. A widget that reads outside data lists each host in `hosts`.
4. The AI runs `portyx check`. It must exit with 0.
5. The tile shows on your dashboard in about 1 second. The AI looks at the dashboard and tells you what it sees.

Your AI can start from one of the three [example widgets](../examples/widgets/README.md). A widget is your own code: read what your AI wrote before you keep it. To remove a widget, delete its folder.

A widget runs in a sandbox, and your AI knows the rules from `AGENTS.md`. It cannot load remote images or call the network directly. A loop in a widget freezes the dashboard tab. The sandbox still lets a widget send small amounts of data to any host. It cannot save a value between page loads (`localStorage` is not available). It reads data through `useFetchJson`, and it opens a link through `List`. Details: [The sandbox](customise.md#the-sandbox).

### Code (core work, needs a clone)

You need a clone only to change portyx itself, for example to add a built-in tile. A Homebrew install has no source tree. Follow [Build from source](install-from-source.md), then tell your AI to open the clone and read [`AGENTS.md`](../AGENTS.md).

- `Read AGENTS.md. Add a built-in tile that shows the price of one coin. Copy the weather tile. Ask me before you add a new outside host.`

Your AI must run `bun run typecheck` and `bun run test` before it says "done".

## 5. How it stays safe

- **The look is only CSS.** The page allows styles, fonts and images from its own address only. A theme cannot load a script or a remote font. The file must be a regular file of 256 KB or less.
- **Widgets are your own code, in a sandbox.** A widget runs in its own sandboxed frame. It cannot touch the dashboard page, the settings or the portyx API. Add only widgets that you trust. A widget that loops freezes the tab, and it can send small amounts of data to any host. The portyx proxy reads only the hosts that the widget lists. A widget that arrives with an import or a restore starts off, and an imported theme waits until you accept it. See [`SECURITY.md`](../SECURITY.md#what-a-widget-can-and-cannot-do).
- **Settings are checked.** portyx validates every value. A bad value returns `400` and changes nothing.
- **A bad file edit is refused.** If your AI breaks `config.json`, portyx keeps the running settings and shows a banner. It keeps the bad file as `config.json.rejected-<time>`. See [A bad edit](customise.md#a-bad-edit).
- **Websites cannot do this.** The daemon refuses writes that come from another website. Programs that run as you can write, like your AI agent. portyx has no password. See [Privacy](privacy.md).
- **Code is tested.** The rules in [`AGENTS.md`](../AGENTS.md) make the AI verify its work.
- **Secrets stay out.** Never ask your AI to put the AI token in a command. Use Settings > Advanced > AI backend.

## 6. Undo

| You changed | Undo it with |
|---|---|
| The theme | Delete `~/.config/portyx/theme.css`. Or move it: `mv ~/.config/portyx/theme.css ~/theme.css.bak` |
| A setting | Ask your AI to set the old value. Or restore a backup: Settings > Backup. |
| A broken `config.json` | Wait for the banner. Your old settings keep running. Fix the file and save again. |
| A widget | Delete its folder in `~/.config/portyx/widgets/`. Or switch it off in Settings > Widgets. |
| Code in a clone | `git checkout` in your clone, or switch back to the Homebrew service. |

Check the [backup folder](data-and-backup.md) first. Backup is on by default. portyx saves a copy of your setup after each change. The copy holds your theme and your widgets too.

## 7. See the change

Ask your AI to check its own work. A good request ends with: "Open http://localhost:5050, tell me what you see, and read Settings > Background for 'Custom theme: active' or an error."

- A saved `theme.css` shows in a fraction of a second. You do not reload.
- A saved `config.json` shows in every open tab in about 0.2 seconds.
- Settings > Background shows "Custom theme: active" while your file is in use. It shows any error too.
- An accent colour you pick in Settings beats the theme accent. Pick "Default" to let `theme.css` decide.

## 8. Try a theme without risk

Run a second copy of portyx with its own folders. Your real tab does not change.

```bash
PORTYX_CONFIG_DIR=/tmp/p/cfg PORTYX_CACHE_DIR=/tmp/p/cache PORTYX_BACKUP_DIR=/tmp/p/bak \
PORTYX_RICE_DIR=/tmp/p/rice PORTYX_DISABLE_REMINDERS=1 portyx serve --port 5094
```

Open `http://127.0.0.1:5094`. Tell your AI to write the theme to `/tmp/p/rice/theme.css`, or a widget to `/tmp/p/rice/widgets/<id>/`. When you like it, copy the file or the folder to `~/.config/portyx/`.

## Tips for better results

- Ask for one thing at a time. Look at the tab. Then ask for the next change.
- Name a mood and 2 or 3 concrete things: "paper, ink on cream, serif accents".
- Say "keep it readable in light and dark".
- If the result looks wrong, ask: "Read Settings > Background. Does it say Custom theme: active? What is the error?"
- Light mode breaks when a theme puts light colours under plain `:root`. Remind your AI: "Scope light values under `:root.light`."

## Share what you make

A theme is one file. A widget is one folder. Share the `theme.css`, the widget folder, or the prompt that made it. Read a widget from another person before you turn it on.
