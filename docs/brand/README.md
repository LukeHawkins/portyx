<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="lockup-accent-paper.svg">
    <img src="lockup-accent.svg" width="320" alt="portyx">
  </picture>
</p>

# portyx brand, v1.0

**The idea:** your page is built from blocks, and the p is built from the same blocks.

The mark is a 4 by 5 block grid. It holds 11 cells and 1 port tile. In one-colour use, the port is knocked out.

## Colour

Mono first, orange accent. Ink and paper carry the brand. Orange is only the port cell and the period.

| Name | Hex | Use |
|---|---|---|
| Ink | `#111111` | Type, the p, dark ground |
| Paper | `#F2F2F2` | Ground, the p on dark |
| Grey | `#8A8A8A` | Secondary text |
| Ghost | `#DEDEDE` | Empty tiles |
| Orange | `#FF5A1F` | Port cell and period only |

Occasional use: a black wordmark on an orange ground, for release posts.

## Typography

### Two places, two rules
- **Brand surfaces** (README images, social cards, release posts, slides, a website): the brand typefaces below. All are free under the SIL Open Font License.
- **Inside the app**: the native Mac stack stays ([`DESIGN.md`](../../DESIGN.md)): New York (`ui-serif`) for the clock and display, SF Pro (`-apple-system`) for UI and body, SF Mono (`ui-monospace`) for numbers and code. It paints instantly with no font download. Do not ship brand fonts in the app.

### Brand typefaces
| Role | Typeface | Use |
|---|---|---|
| Wordmark | Geist Mono Medium, outlined | The master files only. Never type the wordmark. |
| Display | Instrument Serif Regular | Headlines. It echoes the serif clock in the app. |
| Body | Geist Regular | Running text, descriptions. |
| Labels and data | Geist Mono Medium | Labels, port numbers (`:3000`), paths, commands, tags. |

### Scale (1920 px wide surfaces; scale down in proportion)
| Style | Size / line height | Notes |
|---|---|---|
| Display | 96 / 100 | Instrument Serif, tracking -1%, 2 lines max |
| Heading | 48 / 56 | Instrument Serif |
| Body | 24 / 34 | Geist Regular, max 60 characters per line |
| Label | 16 / 20 | Geist Mono Medium, UPPERCASE, tracking +12% (the app's tile headers use the same style) |
| Data | 24 / 32 | Geist Mono Medium, tabular figures |

### Rules
- Sentence case for headlines. Uppercase only for small labels.
- The name is always lowercase, also at the start of a sentence: portyx.
- Port numbers keep the colon: `:3000`, `localhost:5050`.
- Ink on paper or paper on ink for all text. Orange is never text.
- Left-align. Centre only a single line (a cover, a hero).

The wordmark is outlined and spaced by eye. Use the master files. Do not retype it. All brand typefaces are under the SIL Open Font License.

## Tone of voice

### In one line
Plain, calm and honest, like a well-made tool that belongs to you.

### Four principles
1. **Plain.** Short sentences, common words, one idea per sentence. Say what it does, not what it "empowers".
2. **Calm.** The page is quiet, so are the words. No hype, no exclamation marks, no superlatives.
3. **Honest.** Say the limits up front: Mac only, Apple silicon, installed with Homebrew in Terminal. Never overclaim privacy or safety (for example, never write "cannot send data anywhere"). No invented numbers.
4. **Personal.** Talk to one person: "your page", "your Mac", "your AI". Software for an audience of one. Show a real ask in quotes: "Add a tile that counts down to my trip to Lisbon."

### Words
| Say | Avoid |
|---|---|
| homepage, page, new tab (Safari) | dashboard (in brand copy), platform |
| tile (what you see), widget (the code you write) | module, card, app (for a tile) |
| ask your AI | AI-powered, magic, smart |
| local, on your Mac | cloud, sync (unless it is Apple Reminders) |
| free and open source (MIT) | free forever, no strings |
| plain verbs: shows, opens, lists, asks | seamless, blazing, supercharge, revolutionary |

### Mechanics
- British spelling: licence, customise, colour.
- Digits for numbers. Dates as "30 November 2026".
- No em dashes. Use a full stop, a colon or a comma.
- One idea per sentence; 20 words or fewer for instructions.

### Examples
| Do | Don't |
|---|---|
| Your homepage, made by asking. | The AI-powered dashboard that supercharges your workflow! |
| Every local port in one place. | Seamlessly monitor all your services in real time. |
| Mac only, Apple silicon. Installed with Homebrew. | Works everywhere, installs in seconds. |
| Custom tiles run in a sandbox. | Widgets are 100% secure. |

## Clear space

- Mark: 1 cell on all sides.
- Wordmark and lockup: half the x-height on all sides.

## Minimum size

| Asset | Minimum |
|---|---|
| Mark | 16 px |
| Wordmark | 64 px wide |
| Lockup | 96 px wide |

The favicon is a black tile with a paper p and one orange port cell. Use the supplied 16, 32 and 180 px files.

## Do

1. Use ink on paper, or paper on ink, for one-colour work.
2. Keep one orange element for each use: the port or the period.
3. Keep the name lowercase: portyx.

## Do not

1. Do not add a second accent colour, a gradient or a tint.
2. Do not retype, stretch or re-space the wordmark.
3. Do not place the mark on a busy photo. Do not place it on an orange ground without the one-colour version.

## Files

Each of the mark, the wordmark and the lockup comes in 4 versions.

| Suffix | Colours | Use on |
|---|---|---|
| (none) | Ink | Light ground |
| `-paper` | Paper | Dark ground |
| `-accent` | Ink and orange | Light ground |
| `-accent-paper` | Paper and orange | Dark ground |

| Asset | Files |
|---|---|
| Mark | `mark.svg`, `mark-paper.svg`, `mark-accent.svg`, `mark-accent-paper.svg` |
| Wordmark | `wordmark.svg`, `wordmark-paper.svg`, `wordmark-accent.svg`, `wordmark-accent-paper.svg` |
| Lockup | `lockup.svg`, `lockup-paper.svg`, `lockup-accent.svg`, `lockup-accent-paper.svg` |
| Favicon | `favicon.svg`, `favicon-16.png`, `favicon-32.png`, `favicon-180.png` |
