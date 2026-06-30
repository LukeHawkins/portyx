# DESIGN.md — Portyx Design & Art Direction

Source of truth for the visual identity. Update it in the same commit as any change to theme colours, layout, component styles, or motion.

> Before any real UI work, read [`.claude/design-reference/`](.claude/design-reference/). The critical test: *"If you showed this interface to someone and said 'AI made this,' would they believe you immediately? If yes, it fails."* For this project the bar is higher — the north-star is **"looks like something you'd pay for."**

> **Canonical mockup:** [`.claude/design-reference/mockup.png`](.claude/design-reference/mockup.png) — the agreed visual target. Every "the mockup" reference in the docs points here. For layout and component composition the mockup wins; this file wins for rules and rationale.

---

## 1. Identity in one paragraph

A calm, glassy command centre that floats over a living gradient. Frosted bento cards on a deep, muted liquid-gradient wallpaper — near-black and quiet, with content that feels lit from within rather than boxed in. The wallpaper is atmosphere, not spectacle: it sits dark and desaturated so the glass chrome reads cleanly, and the only real colour in the layout comes from the brand app-icons and the single accent. The UI is near-monochrome glass so it never competes. Confident typographic hierarchy (a big, serene clock as the centrepiece), generous breathing room, hairline borders, and a single restrained accent. Slick, not flashy; it should feel like a well-made native app, not a web page.

## 2. Surface system (the core visual idea)

The whole aesthetic is **frosted glass over a gradient photo**, so it gets its own section.

- **Wallpaper** — sourced from `~/Cloud/Wallpapers` (cool liquid-gradient images, e.g. the `magicpattern-*`, `milad-fakurian-*`, `vackground-*` sets). Picked in settings, optional slow rotation. Rendered full-bleed, slightly scaled, with a generous dark scrim — in the refined direction it sits **near-black and very low-saturation** (a faint coloured nebula, not a vivid gradient), so the glass cards and the brand-coloured tiles carry the eye. Any wallpaper must survive this scrim; keep contrast in all cases. The scrim darkness is user-adjustable via **`settings.overlayOpacity`** (0–2, default 1.0): `.wallpaper-scrim` uses `calc(hardcoded-alpha * var(--scrim-alpha, 1))` throughout, and `Wallpaper` sets `--scrim-alpha` as an inline CSS custom property from the live config. Controls: Settings dialog → **Overlay Dimming** slider (saves immediately; below Wallpaper section).
- **Glass cards** — `backdrop-blur` + low-opacity dark fill + a 1px top-inner highlight and hairline border (`rgba(255,255,255,.08)`). Soft, large, diffuse shadows for float. Never pure black, never opaque — the gradient must read faintly through every card.
- **Bento grid** — distinct tiles of varying size on one spatial canvas (see the mockup): tall **left** rail (localhost services), wide **centre** (**pinned** quick-launch strip → big **clock + search** card → **weather** + **now-playing** side by side), tall **right** rail (categorised shortcuts). Consistent gutter; tiles align to a shared grid. The assistant is no longer a bento tile — it lives as a utility shortcut and opens as a full `FormModal` (see §8).
- **Reduced transparency** — honour macOS "Reduce transparency": swap blur for solid tinted fills.
- **Built on shadcn/ui, heavily restyled.** Use shadcn primitives (Card, Button, Input, Dialog, …) for structure, accessibility, and behaviour — then theme them hard into this glass language. Nothing should read as stock shadcn; the defaults are a starting point, not the look.

> **Implementation (Phase 3).** Tokens live in `apps/web/src/index.css`: dark is the identity and lives on `:root` (no class needed, so the page paints dark instantly); `.light` overrides for the toggle. The glass surface is the `.glass` utility (translucent fill + `backdrop-filter` blur + hairline border + inset top highlight + soft float shadow), wrapped by the `GlassCard`/`TileHeader` primitives in `components/ui/glass-card.tsx`. The bento grid is the `.bento` / `.bento-centre` classes. Interactive shadcn primitives are adopted as the phases that need them land (settings Dialog, etc.); Phase 3 hand-rolls only the glass surface, which is bespoke by design.

## 3. Typography

| Role | Family | Source | Fallback |
|---|---|---|---|
| Display (the clock, greeting) | `ui-serif` → **New York** on Apple platforms: a refined high-contrast serif, the one expressive element (the mockup uses a light serif clock) | system | Georgia / Times / serif |
| Body / UI | The `-apple-system` / `BlinkMacSystemFont` / SF Pro stack | system | system-ui |
| Mono (ports, numbers) | `ui-monospace` → **SF Mono** | system | Menlo / monospace |

**Decision — native stack over self-hosted woff2 (Phase 3).** Portyx is a macOS-only Safari new-tab page where instant paint is the headline requirement. The macOS system fonts (New York / SF Pro / SF Mono, exposed via the `ui-serif` / `-apple-system` / `ui-monospace` keywords) give a premium, genuinely native look with *zero* font download and no FOUT — which beats shipping woff2 here. They're also not the AI-reflex fonts (Inter/Playfair/Fraunces) the anti-patterns warn against. Tokens: `--font-sans`, `--font-display`, `--font-mono` in `apps/web/src/index.css`. **No Google Fonts CDN, no JS font loader.** If the project ever needs a non-system display face, self-host it as woff2 (`font-display: swap`, `local()` first, preload) and swap the `--font-display` token.

## 4. Colour

- **Dark by default** (a light mode toggle exists but dark is the identity). Neutrals are **tinted**, never pure grey — cool slate/blue-black to sit with the gradients (prefer OKLCH ramps; see `design-reference/color-and-contrast.md`).
- **The wallpaper is the colour.** UI chrome stays desaturated glass so any wallpaper works.
- **One accent** for interactive emphasis and the "online" state (a confident cyan/blue-green reads well on the dark glass — used for online dots, the now-playing play button, the search caret). Status: online = accent dot, offline = muted/dim row. Shortcut and pinned tiles carry full-colour brand app-icons (favicon/app-icon-derived), which provide the only broad colour in the chrome — keep everything else neutral so they pop.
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

> **Implementation (Phase 3, `apps/web/src/index.css`).** Tile entrance is the `tile-enter` keyframe (fade + 14px rise, `cubic-bezier(0.16,1,0.3,1)`, 600ms) on `.glass`, staggered in reading order via a per-tile `--stagger` index (×55ms, capped well under 500ms). Wallpaper drift is the `wallpaper-drift` keyframe (slow scale 1.06→1.12 + small translate, 64s loop) on `.wallpaper-img`; it pauses (`animation-play-state: paused` under `[data-tab-hidden]`, set by `useDaemonEvents`) while the tab is hidden so it never composites for a backgrounded new-tab page. A track change fades + lifts the Now Playing content in via the `.np-fade` keyframe (420ms), re-triggered by a keyed remount on track identity. `@media (prefers-reduced-motion: reduce)` disables all three; `@media (prefers-reduced-transparency: reduce)` swaps glass blur/alpha for the opaque `--surface-solid`. Theme: dark on `:root`, `.light` override, toggled by `useApplyTheme` + persisted in localStorage (no-flash bootstrap in `index.html`) AND PATCHed to the daemon config so it propagates over SSE to every open tab (Phase 8).

> **Phase 8 additions.** A `ControlsStrip` glass pill (theme toggle + settings gear) is positioned `absolute top-4 right-4` *inside* the clock+search GlassCard — not a fixed overlay. The `SettingsDialog` opens as a fixed glass overlay (`z-30`) with a dark backdrop, animate-in using `tile-enter` at 250ms. Settings sections: Shortcuts (label visibility toggle), Wallpaper (thumbnail grid, immediate-save), Overlay Dimming (slider), Weather Location, Intervals, Gateway URL. All daemon settings PATCH `/api/config` via `patchConfig()` and propagate over SSE; `showShortcutLabels` lives in `localStorage` only. `useDaemonEvents` calls `useUiStore.setTheme` on config events to keep tabs in sync.

## 7. Voice & copy

Direct, warm, personal — it's *your* dashboard. The greeting is human ("Good morning, Luke"). Labels are plain nouns ("Localhost", "Shortcuts", "Now Playing"). Empty states invite action ("No services pinned — add one"). Errors are quiet and specific, never alarming ("Daemon offline — retrying"). No filler, no marketing tone.

## 8. Tile inventory (per the mockup)

Concrete composition of each tile in [`mockup.png`](.claude/design-reference/mockup.png). The mockup is the visual target; deviate only with reason.

- **Localhost** (left rail) — header `LOCALHOST` + an `n / m ONLINE` count. Rows are an accent status dot · name · `:port` (mono) · `ONLINE`/`OFFLINE` label. Offline rows are dimmed, not hidden; pinned services lead, then by port. Hairline dividers between rows; the list scrolls within the tile. Hover reveals per-row pin / rename (inline) / unpin; the header `+` opens an inline "pin by port" form. *(Implemented Phase 4 — `components/tiles/services-tile.tsx`, fed live over SSE via `useDaemonEvents`.)*
- **Weather** (centre, top-left) — header `WEATHER` + location label (`ZÜRICH`) top-right. Big current icon + temp + short condition ("Partly cloudy"), then a multi-day forecast row (day label · icon · high/low). *(Implemented Phase 7 — `components/tiles/weather-tile.tsx`, fed live over SSE. WMO codes 0–99 map to a small set of Lucide icons; condition strings are pre-resolved by the daemon. Current conditions use the `isDay` flag for day/night icon variants; forecast row always uses the daytime icon. Empty state: "Loading…" while the first fetch is in flight, then "Weather unavailable" on error. `WeatherService` in the daemon fetches from Open-Meteo every 15 min (config-driven), caches in memory, and pushes the result over SSE. Stale data for the old location is cleared immediately when the location changes.)*
- **Now Playing** (centre, top-right) — header `NOW PLAYING`. Track title (display serif) + artist, a thin progress bar with elapsed/total timestamps, and transport controls (prev · play/pause · next) with the accent on the play button. *(Implemented Phase 6 — `components/tiles/now-playing-tile.tsx`, fed live over SSE. Cover artwork (daemon-served, falling back to a music glyph) sits left of the title/artist; the progress bar is interpolated client-side between the daemon's infrequent pushes so it advances smoothly; play/pause is optimistic. Content cross-fades on track change via the `.np-fade` keyframe. Empty state: "Nothing playing".)*
- **Clock + search** (centre, main) — the oversized serif clock as the calm anchor (display font, very large, no sub-label), the full date (`FRIDAY · 29 JUNE 2026`), and a full-width pill-shaped search field ("Search Google or type a URL"). The `ControlsStrip` glass pill (theme toggle + settings gear) is anchored `absolute top-4 right-4` *inside* this GlassCard, not a fixed overlay.
- **Assistant** — no longer a bento tile (Phase 11). Now a `"utility"` shortcut with `target: "assistant"`; clicking it dispatches `openModalById("assistant")` which renders `<AssistantModal>` at the `App.tsx` root. The same chat UI (model selector, streaming transcript, stop/clear controls) lives inside a `FormModal` at `max-w-2xl`. The source of truth is `apps/web/src/components/modals/assistant-modal.tsx`; `apps/web/src/lib/utilities.ts` is the built-in utility registry. Talks directly to the LLM gateway over SSE (`lib/llm.ts`); the daemon is not in this path.
- **Pinned** (centre, **above** the clock+search card) — header `PINNED` + `QUICK LAUNCH` affordance; a single row of brand app-icons for fast launch. *(Implemented Phase 5 — `components/tiles/pinned-tile.tsx`: icon-only tiles for the shortcuts flagged `pinned`, reusing the rail's `ShortcutIcon`; click launches. Pinning happens in the Shortcuts rail. Pinned shortcuts are **hidden from the rail** so they only appear here.)*
- **Shortcuts** (right rail) — header `SHORTCUTS` + `EDIT` affordance. Grouped under small-caps section labels (`DEVELOPMENT`, `WORK`, `SOCIAL`, `MEDIA`), each group a grid of labelled full-colour app-icon tiles. *(Implemented Phase 5 — `components/tiles/shortcuts-tile.tsx`, fed live over SSE. Tiles launch on click; `Edit` toggles add/edit/remove. A URL's favicon is the daemon-cached icon; a `"si:<slug>"` Simple Icon SVG renders brand-coloured; a `"lucide:<Name>"` Lucide icon renders muted-foreground; a favicon that fails to load falls back to a letter glyph tinted by a hue derived from the target. Add/edit forms open as glass modals (`FormModal`) over the tile. A settings toggle controls label visibility (`showShortcutLabels`, `localStorage`, Zustand). Phase 11: a third shortcut kind `"utility"` is supported; the add/edit form has a "Tool" tab that shows a picker of built-in utilities from `lib/utilities.ts`; clicking a utility tile dispatches `openModalById` instead of calling the launch API. Both `ShortcutsTile` and `PinnedTile` intercept utility clicks.)*

**Centre column DOM order:** `<ServicesTile>` (left rail) · `<PinnedTile>` · `<GlassCard>` (clock+search, with ControlsStrip inside) · `<WeatherTile>`+`<NowPlayingTile>` bottom row · `<ShortcutsTile>` (right rail). CSS `bento-centre` column is `grid-template-rows: auto minmax(0, 1fr) auto`, so Pinned sits above the main card which expands to fill. There is no AssistantTile in the grid; it opens as `<AssistantModal>` from a utility shortcut (see §8 — Assistant entry).

## 9. Interaction patterns

**FormModal** — add/edit forms that would otherwise push tile content around open as a glass overlay instead. Implemented in `apps/web/src/components/ui/form-modal.tsx`: `position: fixed`, `oklch(0.05 0.01 265 / 0.7)` backdrop, glass panel with `tile-enter 200ms` entrance animation, Escape + backdrop-click to close. The modal panel is rendered as a **sibling of its originating GlassCard** (Fragment pattern in the parent), not inside it — this avoids `position: fixed` being trapped by a `backdrop-filter` ancestor. `aria-modal` + focus-on-mount for accessibility. No Cancel button inside the form; the X in the header and the backdrop handle dismissal.

**IconPicker** — a three-tab inline picker for shortcut icon overrides (`apps/web/src/components/ui/icon-picker.tsx`): *Brands* (Simple Icons, lazy-loaded chunk, searchable by title/slug, 60 results), *Icons* (curated ~70 Lucide icons, searchable), *URL* (custom icon URL input). The trigger button shows the current icon preview; an X chip clears both `icon` and `iconUrl`. The Brands tab loads the `simple-icons` dynamic chunk on first open (module-level cache in `lib/si-icons.ts`); the Icons tab is statically imported. `onChange` emits `{ icon?: string | null; iconUrl?: string | null }` so the caller handles both fields atomically.
