# Typography

> Source: [Impeccable](https://impeccable.style/) by Paul Bakaus (Apache 2.0)

## Vertical Rhythm

Line-height is the base unit for all vertical spacing. If body text uses `line-height: 1.5` on 16px (= 24px), then spacing should be multiples of 24px. This creates subconscious harmony.

## Modular Scale

A 5-size system works for most projects:

| Token | Size | Usage |
|-------|------|-------|
| xs | 0.75rem | Captions, legal |
| sm | 0.875rem | Secondary UI, metadata |
| base | 1rem | Body text |
| lg | 1.25–1.5rem | Subheadings, lead text |
| xl+ | 2–4rem | Headlines, hero text |

Recommended ratios: 1.25 (major third), 1.333 (perfect fourth), 1.5 (perfect fifth). Pick one and use it consistently.

## Measure (Line Length)

Use `ch` units: `max-width: 65ch` for body text. Line-height scales inversely with line length — narrow columns need tighter leading, wide columns need more. For light text on dark backgrounds, increase line-height by 0.05–0.1.

## Font Selection

### Avoid These Reflex Defaults

Inter, DM Sans, IBM Plex, Space Grotesk, Roboto, Open Sans, Lato, Montserrat, Fraunces, Playfair — these create AI monoculture. Using them signals zero typographic thought.

### Selection Process

1. Extract 3 concrete brand descriptors (NOT "modern" or "elegant")
2. Imagine the font as a physical object matching those words
3. Browse catalogues with that object in mind, rejecting initial impulses
4. Avoid repeating fonts from previous projects

### Anti-Reflexes

- Technical briefs don't need serif "warmth" — tech tools should look technical
- Premium/editorial doesn't require trendy expressive serifs
- Children's products don't need rounded fonts
- "Modern" doesn't mean geometric sans-serif

### System Fonts

`-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui` offer native appearance and instant loading. A legitimate choice, not a fallback.

## Font Pairing

"You often don't need a second font. One well-chosen family in multiple weights creates cleaner hierarchy than two competing typefaces."

When pairing IS necessary, contrast across multiple axes:
- Serif + Sans (structural contrast)
- Geometric + Humanist (personality contrast)
- Condensed display + Wide body (proportion contrast)

Never pair similar fonts — they create tension without clear hierarchy.

## OpenType Features

- `tabular-nums` for data tables and numbers
- `diagonal-fractions` for fractions
- `all-small-caps` for abbreviations
- `ligatures: none` for code
- `font-kerning: normal` for explicit kerning

## Web Font Loading

Use `font-display: swap` for visibility. Match fallback metrics to minimise layout shift with `size-adjust`, `ascent-override`, `descent-override`, `line-gap-override`.

## Constraints

- Maximum 2–3 font families per project
- Minimum 16px for body text (WCAG mobile compliance)
- Use rem/em for font sizes to respect user settings
- Never disable zoom (`user-scalable=no`)
