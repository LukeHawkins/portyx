# Spatial Design

> Source: [Impeccable](https://impeccable.style/) by Paul Bakaus (Apache 2.0)

## Spacing System

Use a **4pt base**, not 8pt — better granularity. Recommended scale:

```
4, 8, 12, 16, 24, 32, 48, 64, 96px
```

Use semantic token names (`--space-sm`, `--space-lg`), not value-based (`--spacing-8`). Prefer `gap` over margins for sibling spacing — eliminates margin collapse.

## Grid Systems

### Self-Adjusting Grids

```css
grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
```

Columns maintain 280px minimum, multiply as space allows, remaining items stretch to fill. No breakpoints needed for simple card grids.

### Complex Layouts

Use named grid areas and redefine them at breakpoints:

```css
grid-template-areas:
  "hero hero"
  "main sidebar";
```

## Visual Hierarchy — The Squint Test

Blur your vision. Can you distinguish the primary element, secondary element, and content groupings? If everything appears equally weighted, hierarchy needs work.

### Multi-Dimensional Approach

Don't rely on size alone. Layer 2–3 dimensions simultaneously:

| Dimension | How it works |
|-----------|-------------|
| Size | 3:1+ ratio shows strong hierarchy |
| Weight | Bold vs regular |
| Colour | High-contrast for prominence |
| Position | Top-left = most important |
| Whitespace | Isolation draws focus |

## Cards & Grouping

Spacing and alignment naturally create visual organisation without card wrappers. Reserve cards for:
- Truly distinct, actionable content
- Grid-based comparisons
- Clear interaction boundaries

Avoid nested cards. Use spacing, typography, and subtle dividers instead.

## Optical Fine-Tuning

- **Text alignment**: Text at zero margin-left appears indented. Apply negative margin (~-0.05em) for optical alignment.
- **Icon centring**: Geometric centring often misaligns. Play icons shift right, directional arrows shift toward their direction.
- **Touch targets**: Visual and interactive sizes differ. Maintain 44px minimum touch targets using padding, even for 24px visual icons.

## Depth & Elevation

Establish semantic z-index ordering:
```
dropdown < sticky < modal-backdrop < modal < toast < tooltip
```

Create proportional shadow scales (sm, md, lg, xl) with subtle intensity.

## Anti-Patterns

- Arbitrary spacing outside defined scales
- Uniform spacing everywhere (variety builds hierarchy)
- Size-only hierarchy (combine multiple dimensions)
- Cards for everything (use spacing and typography)
