# Example themes

Each theme is one `theme.css` file. Each theme looks the same in the dark and the light mode.

| Theme | Look |
|---|---|
| `terminal` | Green monospace text on near-black, with sharp edges and a soft glow. |
| `paper` | Dark ink on warm cream, with italic serif accents. |
| `neon` | A synthwave dusk, with magenta and cyan glow on glass tiles. |

## Prompts

Give one of these prompts to your AI.

- `terminal`: "Make my portyx new tab look like a green terminal. Use monospace, green on near-black and crisp corners."
- `paper`: "Make my portyx new tab look like a warm editorial page. Use ink on cream and serif accents."
- `neon`: "Make my portyx new tab a synthwave dusk. Use magenta and cyan glow."

Tell your AI to read `docs/customise.md` first. Tell it to keep text contrast at 4.5:1 or better.

## Use a theme

1. Make the rice folder if it does not exist: `mkdir -p ~/.config/portyx`.
2. Copy the file: `cp examples/themes/terminal/theme.css ~/.config/portyx/theme.css`.
3. Look at the dashboard. It reloads live. You do not restart anything.

To remove a theme, delete `~/.config/portyx/theme.css`.
Settings > Background shows "Custom theme: active" while the file is in use.
If you set an accent colour in Settings, it beats the theme accent. Pick "Default" to use the theme accent.
