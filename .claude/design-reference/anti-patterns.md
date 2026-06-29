# Anti-Patterns — What Screams "AI Made This"

> Source: [Impeccable](https://impeccable.style/) by Paul Bakaus (Apache 2.0)

## Absolute Bans

These two patterns are the strongest AI tells. Never use them:

1. **Side-stripe borders** — `border-left` or `border-right > 1px` on cards, alerts, or callouts. Rewrite using a different visual structure entirely.
2. **Gradient text** — `background-clip: text` with gradients. Find a different way to create emphasis.

## High-Confidence AI Tells

| Pattern | Why it's a problem | Instead |
|---------|-------------------|---------|
| **Purple/violet gradients** | AI's default "techy" accent. Instantly recognisable. | Choose an accent derived from actual brand identity. |
| **AI colour palette monoculture** | Purple + dark bg + blue accents = every AI landing page. | Derive palette from brand context, not defaults. |
| **Inter/DM Sans/Space Grotesk everywhere** | AI reflex fonts. Using them signals zero typographic thought. | Choose fonts that reflect the brand personality (see typography.md). |
| **3-card grid layouts** | The single most common AI layout pattern. | Use editorial asymmetry, varied column widths, or different grouping strategies. |
| **Nested cards ("Cardocalypse")** | Cards inside cards inside cards. | Use spacing, typography, and subtle dividers to group content. |
| **Generic hero + features + CTA structure** | Template thinking, not design thinking. | Lead with what makes YOUR product different. |
| **Thick border accent on cards/alerts** | `border-left: 4px solid var(--accent)` on every callout. | Use background tints, icons, or typography for differentiation. |
| **Pure grey neutrals** | `oklch(50% 0 0)` doesn't exist in nature. Looks sterile. | Add 0.005–0.015 chroma tinted toward your brand hue. |
| **Pure black backgrounds** | `#000` is harsh and unnatural. | Use dark grey: oklch 12–18% lightness with slight chroma. |
| **Uniform spacing everywhere** | Equal padding on everything = no visual hierarchy. | Vary spacing to create rhythm and emphasis. |
| **Size-only hierarchy** | Big text vs small text, nothing else. | Layer 2–3 dimensions: size + weight + colour + whitespace. |
| **Overuse of opacity/alpha** | Heavy transparency = incomplete palette design. | Define explicit colours per context. Exception: focus rings, interactive states. |
| **Bounce/elastic easing** | Feels dated and unprofessional. | Use exponential curves (quart, quint, expo). |

## The Squint Test

Blur your vision. Can you distinguish:
- The primary element?
- The secondary element?
- Content groupings?

If everything appears equally weighted when blurred, your hierarchy needs work. Combine multiple tools: size, weight, colour, position, and whitespace.

## The 60-30-10 Rule

- **60%** — Neutral backgrounds, whitespace, base surfaces
- **30%** — Secondary colours: text, borders, inactive states
- **10%** — Accent: CTAs, highlights, focus states

"Accent colours work *because* they're rare. Overuse kills their power."

## Context is Non-Negotiable

Design skills produce generic output without project context. Before any design work, establish:
- Target audience (designers? developers? both?)
- Brand personality (3 concrete descriptors, not "modern" or "elegant")
- Use cases and user goals
- What makes this product different

Every visual choice should trace back to these answers.
