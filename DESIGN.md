# DESIGN.md — Personal Dash Design & Art Direction

Source of truth for the visual identity. Update it in the same commit as any change to theme colours, layout, component styles, or motion.

> Before any real UI work, read [`.claude/design-reference/`](.claude/design-reference/). The critical test: *"If you showed this interface to someone and said 'AI made this,' would they believe you immediately? If yes, it fails."* For this project the bar is higher — the north-star is **"looks like something you'd pay for."**

---

## 1. Identity in one paragraph

A calm, glassy command centre that floats over a living gradient. Frosted bento cards on a vivid liquid-gradient wallpaper — dark, deep, and quiet, with content that feels lit from within rather than boxed in. The wallpaper carries the colour and life; the UI is near-monochrome glass so it never competes. Confident typographic hierarchy (a big, serene clock as the centrepiece), generous breathing room, hairline borders, and a single restrained accent. Slick, not flashy; it should feel like a well-made native app, not a web page.

## 2. Surface system (the core visual idea)

The whole aesthetic is **frosted glass over a gradient photo**, so it gets its own section.

- **Wallpaper** — sourced from `~/Cloud/Wallpapers` (cool liquid-gradient images, e.g. the `magicpattern-*`, `milad-fakurian-*`, `vackground-*` sets). Picked in settings, optional slow rotation. Rendered full-bleed, slightly scaled, with a subtle dark scrim so glass cards keep contrast in any wallpaper.
- **Glass cards** — `backdrop-blur` + low-opacity dark fill + a 1px top-inner highlight and hairline border (`rgba(255,255,255,.08)`). Soft, large, diffuse shadows for float. Never pure black, never opaque — the gradient must read faintly through every card.
- **Bento grid** — distinct tiles of varying size on one spatial canvas (see the reference mockup): tall **left** rail (localhost services), wide **centre** (controls strip → now-playing → clock → search → weather → pinned quick-launch), tall **right** rail (shortcuts). Consistent gutter; tiles align to a shared grid.
- **Reduced transparency** — honour macOS "Reduce transparency": swap blur for solid tinted fills.

## 3. Typography

| Role | Family | Source | Fallback |
|---|---|---|---|
| Display (the clock, greeting) | A refined high-contrast serif or elegant grotesk — the one expressive element (the mockup uses a light serif clock) | self-hosted woff2 | Georgia / system serif |
| Body / UI | Inter (or the system `-apple-system` stack for native feel) | self-hosted woff2 / system | system-ui |
| Mono (ports, numbers) | A clean mono (e.g. Geist Mono / SF Mono) | self-hosted / system | ui-monospace |

Load rules: `font-display: swap`, `local()` first, preload the display + body weights. **No Google Fonts CDN, no JS font loader** (self-host for speed and privacy — this page must paint instantly).

## 4. Colour

- **Dark by default** (a light mode toggle exists but dark is the identity). Neutrals are **tinted**, never pure grey — cool slate/blue-black to sit with the gradients (prefer OKLCH ramps; see `design-reference/color-and-contrast.md`).
- **The wallpaper is the colour.** UI chrome stays desaturated glass so any wallpaper works.
- **One accent** for interactive emphasis and the "online" state (a confident cyan/blue-green reads well on the liquid gradients). Status: online = accent/green dot, offline = muted red/grey. Shortcut tiles carry their own brand colours (favicon-derived), which provides the only broad colour in the chrome — keep everything else neutral so they pop.
- Text: high-contrast primary, a muted secondary for labels/metadata (the small-caps section labels: `DEVELOPMENT`, `WORK`, …).

## 5. Space & layout

- Generous padding inside cards; the clock tile is the calm visual anchor with the most negative space.
- Section labels are small, letter-spaced, uppercase, muted.
- The "squint test" must still show clear hierarchy: clock dominates, rails are scannable lists/grids.
- Responsive: it's primarily a desktop new-tab page, but cards reflow gracefully and never overflow the viewport — no scrollbars on the default layout.

## 6. Motion

- **Atmospheric, never chrome.** Allowed: a slow wallpaper drift/parallax, gentle card entrance on load (staggered, subtle), smooth state cross-fades (a service flipping online, a track changing), the second hand / time tick.
- Interactions: fast, quiet transitions (120–180ms) on hover/press; spring only where it adds polish (tile press).
- **Always honour `prefers-reduced-motion`** — kill drift and stagger, keep instant state changes.

## 7. Voice & copy

Direct, warm, personal — it's *your* dashboard. The greeting is human ("Good morning, Luke"). Labels are plain nouns ("Localhost", "Shortcuts", "Now Playing"). Empty states invite action ("No services pinned — add one"). Errors are quiet and specific, never alarming ("Daemon offline — retrying"). No filler, no marketing tone.
