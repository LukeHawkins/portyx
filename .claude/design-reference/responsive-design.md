# Responsive Design

> Source: [Impeccable](https://impeccable.style/) by Paul Bakaus (Apache 2.0)

## Mobile-First

Start with base styles for mobile. Use `min-width` queries to progressively enhance. Desktop-first burdens mobile with unnecessary overhead.

## Content-Driven Breakpoints

Don't use arbitrary device widths. Start narrow, expand until the layout breaks, set a breakpoint there. Most projects need ~3 breakpoints (640, 768, 1024px), but `clamp()` reduces dependency on breakpoints.

## Input Method Detection

Screen size doesn't indicate interaction capability. Touchscreen laptops and keyboarded tablets exist.

- **Fine pointers** (mice): compact controls OK
- **Coarse pointers** (touch): 12–20px minimum padding
- **Hover**: never make hover-dependent functionality critical — touch users can't hover

## Safe Areas

Notches and rounded corners need `env()` padding:

```css
padding-bottom: max(1rem, env(safe-area-inset-bottom));
```

## Responsive Images

Use `srcset` with width descriptors for resolution selection. Use `<picture>` for composition changes across breakpoints.

## Fluid Sizing

Use `clamp(min, preferred, max)` for headings and display text on content pages. Use fixed `rem` scales for app UIs, dashboards, and data-dense interfaces.

## Testing

DevTools emulation catches layout issues but misses actual touch interactions, performance constraints, and rendering differences. Validate on real devices.
