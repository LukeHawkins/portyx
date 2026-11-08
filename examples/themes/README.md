# Example themes

Each theme is one `theme.css` file. Most themes look the same in the dark and the light mode. To keep one look in both modes, a theme writes both selectors for the scrim: `.wallpaper-scrim, :root.light .wallpaper-scrim`. The built-in light scrim is more specific than a plain `.wallpaper-scrim`. `forest` has a separate dark look and light look.

| Theme | Look | Picture |
|---|---|---|
| `terminal` | Green monospace text on near-black, with sharp edges and a soft glow. | <img src="../../docs/screenshots/theme-terminal.jpg" alt="The terminal theme" width="280"> |
| `paper` | Dark ink on warm cream, with italic serif accents. | <img src="../../docs/screenshots/theme-paper.jpg" alt="The paper theme" width="280"> |
| `neon` | A synthwave dusk, with magenta and cyan glow on glass tiles. | <img src="../../docs/screenshots/theme-neon.jpg" alt="The neon theme" width="280"> |
| `arctic` | Calm, frosted blue-grey with light glass tiles. | <img src="../../docs/screenshots/theme-arctic.jpg" alt="The arctic theme" width="280"> |
| `mono` | Stark black and white, with hard square edges, no glass and no blur. | <img src="../../docs/screenshots/theme-mono.jpg" alt="The mono theme" width="280"> |
| `sunset` | Warm 1970s retro: burnt orange stripes, cream tiles and brown ink. | <img src="../../docs/screenshots/theme-sunset.jpg" alt="The sunset theme" width="280"> |
| `forest` | Calm sage and forest green with soft glass. It has a true dark look and a true light look. | <img src="../../docs/screenshots/theme-forest.jpg" alt="The forest theme" width="280"> |

## Prompts

Give one of these prompts to your AI.

- `terminal`: "Make my portyx homepage look like a green terminal. Use monospace, green on near-black and crisp corners."
- `paper`: "Make my portyx homepage look like a warm editorial page. Use ink on cream and serif accents."
- `neon`: "Make my portyx homepage a synthwave dusk. Use magenta and cyan glow."
- `arctic`: "Make my portyx homepage calm and cool. Use frosted blue-grey and light glass."
- `mono`: "Make my portyx homepage stark and brutalist. Use black and white, hard square edges, no glass and no blur."
- `sunset`: "Make my portyx homepage look like the 1970s. Use burnt orange, cream and brown, with rounded shapes."
- `forest`: "Make my portyx homepage calm and green. Use sage and forest green with soft glass. It must look right in both light and dark mode."

Tell your AI to read `docs/customise.md` first. Tell it to keep text contrast at 4.5:1 or better.

## Use a theme

1. Make the rice folder if it does not exist: `mkdir -p ~/.config/portyx`.
2. Copy the file: `cp examples/themes/terminal/theme.css ~/.config/portyx/theme.css`.
3. Look at the dashboard. It reloads live. You do not restart anything.

To remove a theme, delete `~/.config/portyx/theme.css`.
A theme can also place and size your widgets with the hook `.tile-widget-<id>`: see [Widgets](../../docs/customise.md#place-and-size-a-widget). A theme that arrives by import waits until you accept it.
Settings > Background shows "Custom theme: active" while the file is in use.
If you set an accent colour in Settings, it beats the theme accent. Pick "Default" to use the theme accent.
