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
