# Customise portyx with your AI

portyx has no theme store. It has your AI. You describe the result. The AI writes the file. portyx shows it at once.

portyx has no AI inside. Your AI works from outside, on your own files. Use any AI: Claude Code, Codex, Cursor, Gemini CLI, ChatGPT or another.

<p align="center">
  <img src="screenshots/ai-prompt.jpg" width="800" alt="A chat prompt saying 'Make my new tab look like an old terminal' next to the terminal theme it produced">
</p>

## 1. Pick your route

| Your AI | What it can do | Start with |
|---|---|---|
| **An agent with file access** (Claude Code, Codex, Cursor, Gemini CLI) | Write `theme.css`, call the settings API, edit code | The setup prompt in step 2 |
| **A chat only** (ChatGPT in a browser) | Write the text of `theme.css`. You save it. | The chat prompt in step 3 |

What an AI can change:

| You say | Your AI changes | Where |
|---|---|---|
| "Make my new tab look like an old terminal." | Colours, fonts, glow, corners | `~/.config/portyx/theme.css` |
| "Make the clock bigger." | The clock size | `theme.css` |
| "Hide the weather tile." | A tile | `theme.css` |
| "Add my 5 work links." | Shortcuts in a "Work" category | The settings API |
| "Tab to search first." | The keyboard order | The settings API |
| "Use the photos in `~/Pictures/wallpapers`." | The image folder | The settings API |
| "Add a tile with the price of one coin." | A new tile | The source code (a clone) |

## 2. Paste the setup prompt (agents)

```text
I use portyx, a local new-tab dashboard on my Mac. Help me customise it.

First read this guide in full:
https://raw.githubusercontent.com/LukeHawkins/portyx/main/docs/customise.md

Rules:
- Look and style: write only ~/.config/portyx/theme.css. Create the folder with mkdir -p if it is missing.
- Settings, shortcuts and pinned servers: use PATCH, POST or GET on http://127.0.0.1:5050/api/config (and /api/shortcuts, /api/services). Send Content-Type: application/json.
- Do not edit any other file on my Mac.
- Do not put a token or a secret in a command.
- Before a change, tell me what you will change in one line. After it, read the result back to confirm.
- Tell me how to undo each change.

My first request: <say what you want>
```

**Cursor and similar editors.** Open the folder `~/.config/portyx` as a workspace. The agent then sees `theme.css` and your diffs. To get history, make that folder a git repo once: `cd ~/.config/portyx && git init`, then commit before each big change. For code changes, open a clone of the repo and let the agent read [`AGENTS.md`](../AGENTS.md).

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

## 4. Prompts to copy

Add each one after the setup prompt.

### The seven example themes

Each is one `theme.css` file in [`examples/themes`](../examples/themes/README.md). Each was made by an AI from [`customise.md`](customise.md) alone.

| Theme | Prompt |
|---|---|
| terminal | "Make my portyx new tab look like a green terminal. Use monospace, green on near-black and crisp corners." |
| paper | "Make my portyx new tab look like a warm editorial page. Use ink on cream and serif accents." |
| neon | "Make my portyx new tab a synthwave dusk. Use magenta and cyan glow." |
| arctic | "Make my portyx new tab calm and cool. Use frosted blue-grey and light glass." |
| mono | "Make my portyx new tab stark and brutalist. Use black and white, hard square edges, no glass and no blur." |
| sunset | "Make my portyx new tab look like the 1970s. Use burnt orange, cream and brown, with rounded shapes." |
| forest | "Make my portyx new tab calm and green. Use sage and forest green with soft glass. It must look right in both light and dark mode." |

### Look

- `Make the tiles flatter: no blur, a thin border, a smaller corner radius. Keep it readable in light and dark.`
- `Make the clock much larger.` (The AI should use the [clock recipe](customise.md#make-the-clock-bigger).)
- `Make a calm green theme. It must work in light and dark.`
- `Increase the gap between tiles and the padding around the page.`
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

### Code (needs a clone)

A Homebrew install has no source tree. For code changes, follow [Build from source](install-from-source.md), then tell your AI to open the clone and read [`AGENTS.md`](../AGENTS.md).

- `Read AGENTS.md. Add a tile that shows the price of one coin. Copy the weather tile. Ask me before you add a new outside host.`
- `Read AGENTS.md. Move the weather tile into the left rail.` (A source edit. See [Move a tile](customise.md#move-a-tile).)

Your AI must run `bun run typecheck` and `bun run test` before it says "done".

## 5. How it stays safe

- **The look is only CSS.** The page allows styles, fonts and images from its own address only. A theme cannot load a script or a remote font. The file must be a regular file of 256 KB or less.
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
| Code | `git checkout` in your clone, or switch back to the Homebrew service. |

Set a [backup folder](data-and-backup.md) first. portyx then saves a copy of your setup after each change.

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

Open `http://127.0.0.1:5094`. Tell your AI to write the theme to `/tmp/p/rice/theme.css`. When you like it, copy the file to `~/.config/portyx/theme.css`.

## Tips for better results

- Ask for one thing at a time. Look at the tab. Then ask for the next change.
- Name a mood and 2 or 3 concrete things: "paper, ink on cream, serif accents".
- Say "keep it readable in light and dark".
- If the result looks wrong, ask: "Read Settings > Background. Does it say Custom theme: active? What is the error?"
- Light mode breaks when a theme puts light colours under plain `:root`. Remind your AI: "Scope light values under `:root.light`."

## Share what you make

A theme is one file. Share the `theme.css`, or the prompt that made it.
