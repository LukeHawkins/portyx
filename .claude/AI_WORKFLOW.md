# AI Development Workflow

This is how work gets done in this repo. The loop is: **preplan heavily in `PLAN.md` → execute a phase at a time → persist context before the window closes.**

## The workflow at a glance

0. **Kick off once.** On a fresh fork, `/kickoff` interviews you about the whole project, agrees a plan, then fills in every MD file and preplans every phase in `PLAN.md`. You run this once, at the very start.
1. **Plan as you go.** Decisions and scope live in `PLAN.md` (phased, checkbox-driven) and `DECISIONS.md` (the why). `/kickoff` writes the initial plan; `/plan` adds or refines individual phases later. Heavy planning up front is the point — it's cheaper than rework.
2. **Execute a phase.** `/phase X` works through Phase X's `- [ ]` items one at a time, committing each — then automatically hardens the phase before finishing.
3. **Persist before you close.** `/goodbye` scans the conversation and writes durable knowledge into the repo's MD files so the next session starts informed.
4. **Sanity-check.** `/audit X` reports, read-only, whether what's marked done in `PLAN.md` actually matches the code. `/harden X` is its active counterpart — it fixes what it safely can. `/phase` runs `/harden` for you at the end; run it by hand to clean up older work.

## Phase Execution

When asked to "run phase X" (or via `/phase X`):

1. Read `PLAN.md` and find the phase.
2. Work through each `- [ ]` item **one at a time, in order**.
3. For each item:
   a. Announce the step.
   b. Read the files it depends on or affects, then implement it.
   c. Verify it works (run tests, check compilation, start the dev server — whatever is appropriate). Fix issues before moving on.
   d. Mark done in `PLAN.md`: `- [ ]` → `- [x]`.
   e. Commit all changes for that step (including the `PLAN.md` update). One commit per item.
4. Move to the next item. **If a step fails and you can't fix it after a reasonable attempt, stop and report — don't skip ahead.**
5. After the phase, summarise what was done.
6. **Harden it.** Run a review-and-fix pass over the phase (`/harden`, or the steps in `.claude/commands/harden.md`): catch bugs, convention drift, dead code, simplifications, and missing tests; fix what's safe, commit each fix, and surface only genuinely ambiguous calls with a recommendation.

## Process Cleanup

- **Always kill processes you start.** `bun run dev`, `docker compose up`, any long-running process — kill it before moving on.
- When a phase completes or is interrupted, ensure no orphaned processes remain.

## AI-Friendly File Structure

- **One concern per file.** Route handler, service function, type definition — separate files.
- **Explicit barrel exports.** Every directory with multiple files has an `index.ts` re-exporting the public API.
- **Flat over deep.** Prefer `routes/users.ts` over `routes/users/handlers/create.ts`. Only nest when a module genuinely has internal structure.
- **Co-locate tests.** `resolve.ts` → `resolve.test.ts` in the same directory. Cross-module integration tests go in `__tests__/`.
- **Types near usage.** Shared types in a `shared` location; module-local types stay local.
- **No magic.** No dynamic imports, string-based routing, or convention-over-configuration that requires reading docs to follow.

## Keeping CLAUDE.md Files Current

The root `CLAUDE.md` is loaded automatically every session — and each workspace/app can have its own. They must describe what's there **now**: key files, types, APIs, component roles, and cross-cutting patterns (prop chains, data flows).

What to capture:
- **Component/module roles** — what each file does.
- **Cross-cutting patterns** — any pattern touching 3+ files in a chain. Document the flow, the data structure, and how to extend it.
- **Cross-page/module data dependencies** — when one part references data owned by another.
- **Prop threading chains** — props passed through multiple component levels.

If the repo grows into a monorepo, give each `apps/*` and `packages/*` its own `CLAUDE.md` and list them here.

## Reading Existing Code

Before modifying any file, read it first. Before implementing a step, read the files it will depend on or affect. The project is small enough that scanning the relevant area before changing it is fast and prevents mistakes.
