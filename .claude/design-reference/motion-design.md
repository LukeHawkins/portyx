# Motion Design

> Source: [Impeccable](https://impeccable.style/) by Paul Bakaus (Apache 2.0)

## The 100/300/500 Rule

| Duration | Use case |
|----------|----------|
| 100–150ms | Instant feedback: buttons, toggles, hovers |
| 200–300ms | State changes: menus, tooltips, tabs |
| 300–500ms | Layout shifts: accordions, modals, panels |
| 500–800ms | Entrance animations: page loads, hero elements |

Exit animations should be ~75% of entrance duration.

## Easing

Avoid the generic `ease` keyword. Use exponential curves:

| Context | Curve |
|---------|-------|
| Entries (ease-out) | `cubic-bezier(0.16, 1, 0.3, 1)` |
| Exits (ease-in) | `cubic-bezier(0.7, 0, 0.84, 0)` |
| Toggles (ease-in-out) | `cubic-bezier(0.65, 0, 0.35, 1)` |

**Never use bounce or elastic easing** — they feel dated and unprofessional.

## Performance

Only animate `transform` and `opacity` to avoid layout thrashing. For height animations, use `grid-template-rows: 0fr → 1fr` instead of direct height changes.

## Stagger

When animating lists or groups, stagger entries by 30–50ms per item. Cap total stagger time at ~500ms for readability.

## Reduced Motion

Support `prefers-reduced-motion` — affects ~35% of adults over 40. Replace animations with instant state changes or fade-only transitions.

## Perceived Performance

The 80ms threshold is when brains perceive simultaneity. Use:
- Preemptive animation starts (begin before data arrives)
- Progressive content loading
- Optimistic UI updates (show success, rollback on failure)

Don't appear *too* instant on complex operations — speed can reduce perceived legitimacy.
