# Colour & Contrast

> Source: [Impeccable](https://impeccable.style/) by Paul Bakaus (Apache 2.0)

## Use OKLCH, Not HSL

OKLCH is perceptually uniform — equal steps in lightness *look* equal. HSL is not.

```
oklch(lightness chroma hue)
  lightness: 0–100%
  chroma:    ~0–0.4
  hue:       0–360
```

- Build variants by holding chroma + hue constant, varying lightness only.
- Reduce chroma approaching white/black to avoid garish appearance.
- Hue selection is a brand decision, not a reflex. Avoid defaulting to blue (250) or warm orange (60) — these are overused AI defaults.

## Tinted Neutrals

Pure grey is a design smell. Add small chroma (0.005–0.015) to ALL neutrals.

- Tint hue toward your project's brand colour for subconscious cohesion.
- Reject formulas like "warm = friendly, cool = tech."
- Even 0.005 chroma is perceptible without being obvious.

## Palette Structure

Required roles:
- **Primary**: Brand, CTAs, key actions (1 colour, 3–5 shades)
- **Neutral**: Text, backgrounds, borders (9–11 shade scale)
- **Semantic**: Success, error, warning, info (4 colours, 2–3 shades each)
- **Surface**: Cards, modals, overlays (2–3 elevation levels)

Skip secondary/tertiary unless genuinely necessary. Most apps work with one accent.

## 60-30-10 Rule

- **60%** neutral backgrounds, whitespace, base surfaces
- **30%** secondary — text, borders, inactive states
- **10%** accent — CTAs, highlights, focus states

## WCAG Contrast Requirements

| Content | AA Minimum | AAA Target |
|---------|-----------|-----------|
| Body text | 4.5:1 | 7:1 |
| Large text (18px+ or 14px bold) | 3:1 | 4.5:1 |
| UI components, icons | 3:1 | 4.5:1 |
| Placeholder text | 4.5:1 | — |

### Dangerous Combinations

- Light grey text on white (#1 accessibility failure)
- Grey text on coloured backgrounds
- Red on green (8% of men are colour-blind)
- Blue on red (visual vibration)
- Yellow on white
- Thin light text on images

## Dark Mode

Dark mode is NOT inversion. Key differences:

| Light | Dark |
|-------|------|
| Shadows for depth | Lighter surfaces for depth (no shadows) |
| Dark text on light | Light text on dark (reduce font weight by ~50) |
| Vibrant accents | Desaturate accents slightly |
| White backgrounds | Never pure black — use dark grey (oklch 12–18%) |

Build a 3-step surface scale: higher elevations = lighter (e.g., 15%/20%/25% lightness). Use same hue and chroma as brand colour, vary lightness only.

## Alpha Is a Design Smell

Heavy transparency indicates an incomplete palette. Alpha creates unpredictable contrast, performance issues, and inconsistency. Define explicit overlay colours per context instead. Exception: focus rings and interactive states where transparency is necessary.

## Never

- Rely on colour alone to convey information
- Use palettes without clear colour roles
- Use pure black (#000) for large areas
- Skip colourblindness testing
