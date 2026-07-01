# Code Conventions

Starting conventions. Keep this file matched to what the project actually does — add rules as patterns settle, delete ones that don't apply.

## TypeScript

- **Strict mode everywhere.** No `any` unless genuinely unavoidable — and comment *why* when you reach for it.
- **Path aliases** over deep relative imports (e.g. `@web/`, `@api/`, `@shared/`). Configure in `tsconfig.json` + Vite/Bun.
- **Explicit module boundaries.** Node packages (`apps/daemon`, `packages/shared`) export their public API through an `index.ts` barrel — import from the barrel, not deep internals. The web SPA (`apps/web`) follows the React/Vite/shadcn idiom instead: direct `@web/...` imports (`@web/components/ui/glass-card`, `@web/lib/api`), no per-directory barrels.

## API (if the project has one)

- **RESTful, grouped by resource.** Always return typed responses.
- **Consistent error shape**: `{ error: string, code: string, details?: unknown }`.
- **Validate at the edge.** Parse/validate input in the route layer; services assume valid input.

## Database (if used)

- **All schema changes go through migrations** (Drizzle). Never raw SQL in application code.
- **Pure logic stays pure.** Domain/transform logic has zero side effects; all I/O lives in the service layer.

## UI

- **Component library first.** Use the project's chosen primitives; don't hand-roll a parallel design system for app chrome — save that energy for the actual product.
- **Polish defaults**: dark mode by default with a light toggle; minimalist and clean; subtle transitions on interaction; skeleton screens over spinners. It should feel premium and responsive.
- **Icons**: Lucide (`lucide-react`) unless the project says otherwise. Tree-shakeable, consistent.
- **Shortcut icon field format**: `Shortcut.icon` uses a prefix string — `"si:<slug>"` for Simple Icons (lazy-loaded chunk), `"lucide:<Name>"` for Lucide icons (curated static list in `apps/web/src/lib/lucide-icons.ts`). Takes precedence over `iconUrl`. The daemon stores this field opaquely; only the frontend interprets the prefix.
- **rAF/closure ref narrowing**: TypeScript cannot narrow a `useRef` value captured in an inner function (e.g. a `tick()` passed to `requestAnimationFrame`). Even if the outer `useEffect` early-returns on `null`, the inner function still needs its own `if (!ref) return` guard — the early return only narrows in the linear flow, not inside closures.
- **Add/edit forms open as `FormModal`** (not inline) — see `apps/web/src/components/ui/form-modal.tsx`. Render the modal as a sibling of its originating `GlassCard` (Fragment pattern) so `position: fixed` isn't trapped by `backdrop-filter`.
- **`backdrop-filter` creates a new containing block for `position: fixed`** in WebKit/Blink. Any `position: fixed` child (modal, tooltip, About overlay) that needs to cover the full viewport **must** use `createPortal(…, document.body)` to escape the filtered ancestor — rendering it inside the card will scope it to the card's paint area instead.
- **`position: absolute` toggle thumbs: use `left`, not `transform`.** An `absolute` element with no explicit `left` uses the browser's static-position calculation. Inside a flex-item ancestry, that can default to the trailing edge of the containing block, so `translateX(2px)` offsets from the *right* rather than the left. Fix: set `left: 2px` / `left: 18px` directly with `transition: left 150ms ease` inline — `left` is always relative to the positioned ancestor's left edge regardless of flex context.
- **Build-time constants via Vite `define`**: inject values from `package.json` (e.g. `version`) into the bundle using `define: { __APP_VERSION__: JSON.stringify(version) }` in `vite.config.ts`, then declare `declare const __APP_VERSION__: string` in `vite-env.d.ts`.
- **Read [`design-reference/`](design-reference/) for any real UI work** — the goal is output that doesn't look AI-generated.
- **Dev-only overlays must use `import.meta.hot`, not `import.meta.env.DEV`.** `import.meta.hot` is only defined when Vite's HMR is active; `import.meta.env.DEV` can be true in non-HMR dev builds and has leaked into production in the past. Gate any tool that must never ship (e.g. Agentation) on `import.meta.hot`.
- **All tile components accept `className` and pass it through to their root `GlassCard`.** This is required for CSS-based responsive reordering — the `tile-*` class (e.g. `tile-clock`, `tile-todo`) on the GlassCard is the hook for `order`, `grid-column`, `max-height`, and compact-mode visibility rules. When adding a new tile, always include `{ style?: CSSProperties; className?: string }` in its props and merge `className` via `cn(...)` on the GlassCard.
- **Responsive tile reordering uses `display: contents` + CSS `order`, not DOM restructuring.** At tablet/mobile breakpoints, wrapper containers get `display: contents` so their tile children become direct grid children of `.bento`, where CSS `order` takes effect. Never reorder tiles by changing JSX structure — keep the desktop DOM order and let CSS handle the rest. See `apps/web/src/index.css` for the three-tier breakpoint implementation.
- **Keyboard tab order: use explicit positive `tabIndex` values, not DOM order or JS interceptors.** The dashboard tab cycle is SearchBar (`tabIndex={1}`) → Quick Launch buttons (`tabIndex={2}`) → Shortcut buttons (`tabIndex={3}`). All other interactive elements (ControlsStrip, TodoTile, ServicesTile, NowPlayingTile transports, tile header utility buttons) carry `tabIndex={-1}` so they stay mouse-accessible but out of the Tab flow. Do not try to manage this with `onKeyDown` interceptors or DOM queries — the browser's native positive-tabIndex ordering is the only reliable mechanism.
- **SearchBar auto-focuses on mount and on `visibilitychange`.** A `useEffect` in `SearchBar` calls `inputRef.current?.focus()` immediately on mount (so Cmd+T → type works) and re-focuses whenever `document.visibilityState === "visible"` (so switching back to the tab also works). The `⌘K` shortcut focuses it too.

## State

- **Zustand** for client state — minimal, no boilerplate. Redux is overkill; don't reach for it.
- **TanStack Query** for server state, caching, and mutations.

## Formatting & tooling

- **Biome** for lint + format. Configured once in `biome.json`, no debates. Run `bun run lint:fix` before committing if unsure.
- **2-space indent, double quotes, trailing commas, 100-col width** (set in `biome.json`).

## Dependency hygiene

- Prefer the leanest tool that does the job. Every dependency is a liability — justify it (and ideally record the reasoning in `STACK.md`).
- **Version-align shared runtime deps across workspaces.** If the repo is a monorepo, `react`/`react-dom`/etc. must carry the *exact* same semver range in every `package.json` that lists them, or bundlers hoist mismatched copies and break at runtime. Bump everywhere at once + `bun install`.
