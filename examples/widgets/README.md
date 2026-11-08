# Example widgets

A widget is a new tile for your dashboard. Each folder here holds one widget: a `tile.tsx` file and a `widget.json` file. The full guide is [Widgets](../../docs/customise.md#4-widgets). Your AI can write a widget for you from one sentence: see [Widget prompts](../../docs/with-ai.md#widget-prompts).

<img src="../../docs/screenshots/widgets.jpg" alt="The portyx dashboard with the three example widgets: a coin price, a focus timer in place of Now Playing, and a countdown" width="640">

| Widget | What it does |
|---|---|
| `coin-price` | Shows the price of one coin, the 24 h change and a 7 day line. It refreshes every 60 seconds. It joins the right column. |
| `focus-timer` | Runs a 25 minute focus timer with Start, Pause and Reset. It replaces the Now Playing tile. It uses no network. |
| `countdown` | Shows the days left until a date that you set. It joins the left column. It uses no network. |

## Prompts

Give one of these prompts to your AI. Open the AI tool in `~/.config/portyx/` first. The AI reads `AGENTS.md` there.

- `coin-price`: "Add a portyx widget that shows the Ethereum price in euros from CoinGecko. Show the 24 hour change. Refresh it every 60 seconds. Put it in the right column."
- `focus-timer`: "Add a portyx widget with a calm 25 minute focus timer. Give it Start, Pause and Reset buttons. Make it replace the Now Playing tile."
- `countdown`: "Add a portyx widget that counts the days until my trip on 12 February 2027. Put the date in one constant at the top of the file. Put it in the left column."

## Install one

1. Copy the folder: `mkdir -p ~/.config/portyx/widgets && cp -R examples/widgets/coin-price ~/.config/portyx/widgets/`
2. Look at the dashboard. The tile shows at once. You do not restart anything. If it does not show, look in Settings > Widgets: the switch may be off.
3. Optional: run `portyx check` to test every widget.

To remove a widget, delete its folder from `~/.config/portyx/widgets/`.

## Change a widget

- `coin-price`: change `COIN` and `CURRENCY` at the top of `tile.tsx`. Change `title` and `icon` in `widget.json`.
- `focus-timer`: change `MINUTES` at the top of `tile.tsx`.
- `countdown`: change `DATE` at the top of `tile.tsx`. Change `title` in `widget.json` to name the event.

## Notes

- `coin-price` reads `api.coingecko.com`. This host is in `hosts` in `widget.json`. The free CoinGecko API has a rate limit. The tile shows a plain message when the limit is reached, and it recovers at the next refresh.
- Each widget uses theme colours only. It looks right in light mode, dark mode and the themes in `examples/themes`.
- Each widget runs in its own sandbox. It can show things and read data from the hosts in its `widget.json`, and nothing else. See [`SECURITY.md`](../../SECURITY.md#what-a-widget-can-and-cannot-do).
