# Testing Strategy

AI is the primary developer — tests are how AI verifies its own work and catches regressions. Tests should be meaningful, not ceremonial. **No pointless tests, no chasing coverage numbers.** Test the logic that would actually hurt if it broke.

## Levels

**1. Unit tests (`bun test`) — pure logic**

Fast, pure-function tests for the core logic / IP of the project. These are the highest-value tests: validation rules, transforms, resolution, parsing, edge cases, round-tripping.

Co-located: `resolve.ts` → `resolve.test.ts` in the same directory.

**2. Integration tests (`bun test`) — routes and services**

If the project has an API, test endpoints against a real database (not mocks). Postgres in Docker makes this fast. Cover the flows that matter: auth, CRUD with validation, error shapes.

**3. E2E tests (Playwright) — critical user journeys only**

Add when there's a real UI and a journey worth protecting (auth, the primary flow). Keep the set small and high-signal. The dev stack must be running. Screenshots/output go in a gitignored directory.

## Rules

- **Always run `bun run test`, not raw `bun test`** — see [`COMMANDS.md`](COMMANDS.md) for why.
- A test that can't fail teaches nothing — delete it.
- Tests must pass before any commit. Broken test = fix first, don't commit around it.
- When a bug is found, add the test that would have caught it, then fix it.

## Gotchas (happy-dom + bun:test)

- **Testing `<img>` fallback/error logic:** happy-dom resolves an `<img src>` against the document's `about:blank` base, so a **relative** `src` (`/icons/x.png`) throws there and synchronously dispatches an `error` event — pre-empting the case under test and flipping the component to its fallback before you can assert. Use **absolute** URLs (`http://host/x.png`) in such tests. Image file-loading is off by default (no real fetch unless `enableImageFileLoading`), so absolute URLs won't network. Then drive the failure deterministically with `fireEvent.error(img)` (see `shortcuts-tile.test.tsx`).
- **Testing SSE hooks (`useDaemonEvents`):** there's no real `EventSource` under `bun test`. Swap `globalThis.EventSource` for a controllable fake that captures listeners and exposes an `emit(type, data)` helper (and `onopen`/`onerror`), assert on the cache/store, restore in `afterEach` (see `use-daemon-events.test.tsx`).
- **Testing SSE *routes*:** `app.request("/api/events")` returns a streaming body that never ends (heartbeat loop); read a bounded number of `\n\n`-separated frames then `reader.cancel()` rather than draining to completion (see `events.test.ts`).
- **Zustand store state bleeds between tests.** Zustand stores are module-level singletons. If a test mutates shared state (e.g. `shortcutsEditing`) and the next test assumes the initial value, it will silently see stale state. Reset in `afterEach`: `useUiStore.setState({ shortcutsEditing: false })` (or whichever fields the test touched). The `cleanup` call from RTL does *not* reset Zustand — you must reset it explicitly (see `shortcuts-tile.test.tsx`).
