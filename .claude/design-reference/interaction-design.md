# Interaction Design

> Source: [Impeccable](https://impeccable.style/) by Paul Bakaus (Apache 2.0)

## Eight Interactive States

Every interactive element needs all eight:

| State | When | Visual treatment |
|-------|------|-----------------|
| Default | At rest | Base styling |
| Hover | Pointer over (not touch) | Subtle lift, colour shift |
| Focus | Keyboard/programmatic | Visible ring (2–3px, 3:1 contrast) |
| Active | Being pressed | Pressed in, darker |
| Disabled | Not interactive | Reduced opacity, no pointer |
| Loading | Processing | Spinner or skeleton |
| Error | Invalid | Red border, icon, message |
| Success | Completed | Green check, confirmation |

"Designing hover without focus" misses that keyboard users never see hover states.

## Focus Rings

Never remove focus indicators without replacement. Use `:focus-visible` to show rings only for keyboard navigation, not mouse clicks. Requirements: high contrast (3:1 minimum), 2–3px thickness, offset from element.

## Forms

- Always use visible `<label>` elements — placeholders disappear on input
- Validate on blur, not on every keystroke (exception: password strength)
- Place errors below fields with `aria-describedby`
- Placeholder text still needs 4.5:1 contrast

## Loading States

Skeleton screens > spinners. They preview content shape and feel faster. For low-stakes actions, use optimistic updates: show success immediately, rollback on failure.

## Modals

Use native `<dialog>` with `.showModal()` for automatic focus trapping and Escape-to-close. Use `inert` attribute on background content.

## Destructive Actions

"Undo is better than confirmation dialogs" — users mindlessly click through confirmations. Remove immediately, show undo toast, delete after expiration. Reserve confirmation for: irreversible account actions, high-cost operations, batch deletions.

## Touch Targets

Minimum 44x44px interactive area, even if the visual element is smaller. Use padding or pseudo-elements to expand the hit area.

## Anti-Patterns

- Focus indicators removed without replacement
- Placeholder text used as labels
- Touch targets < 44px
- Generic error messages ("Something went wrong")
- Custom controls without ARIA or keyboard support
- `z-index: 9999` — use a semantic scale instead
