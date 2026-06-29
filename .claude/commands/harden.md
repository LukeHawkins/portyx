Review and harden recently completed work, fixing what's safe to fix. Target: $ARGUMENTS

`$ARGUMENTS` names what to harden (e.g. "Phase 4", "auth flow"). Omitted → the work just completed in this session (the current phase / recent commits).

This is the **active** counterpart to `/audit`. `/audit` reports and stops; `/harden` goes back over the work, finds problems and improvements, and **fixes the ones it's confident about** — committing each as it goes. Run it at the end of a phase to clean up before moving on.

## Mindset

- **Obvious fix → just do it.** Don't ask permission to fix a clear bug, delete dead code, or tighten a type.
- **Unsure but there's a sensible default → do it, and note it** in the summary so the user can veto. Lean toward action.
- **Genuinely ambiguous, risky, or changes product behaviour/scope → ask.** Batch these into one short set of questions at the end with a recommended option for each. Never block mid-pass waiting on an answer you can reasonably default.
- Stay within the audited surface. Don't rewrite unrelated areas or expand scope. MVP mindset (see CLAUDE.md) — clean, don't gold-plate.

## Steps

1. **Scope it.** Identify the files and exports the target covers. Use `git log`/`git diff` for the phase's commits if scope is "the work just done". Read the relevant code before judging it.
2. **Sweep for issues**, in roughly this order:
   - **Correctness** — bugs, wrong edge-case handling, unhandled errors, race conditions, off-by-ones, missing `await`s, leaks.
   - **Conventions & drift** — does it match `.claude/CONVENTIONS.md`, the file-structure rules in `.claude/AI_WORKFLOW.md`, and the relevant `CLAUDE.md`? Fix violations.
   - **Dead weight & duplication** — unused code/exports/deps, copy-paste that should be shared, needless indirection.
   - **Simplification & optimisation** — clearer control flow, removing premature abstraction, obvious perf wins (N+1s, redundant work). Only optimise where it's clearly worth it — don't trade readability for micro-gains.
   - **Tests** — run `bun run test`. Then close coverage gaps: untested branches, error paths, and edge cases for the new code. Add the tests that would have caught a real regression; skip trivial ones.
3. **Fix as you go.** Apply each safe fix, following the repo's commit rules:
   - One logical change per commit, imperative message, no AI attribution.
   - `bun run test` must pass before every commit.
   - If the change touches architecture / files / data flow, update the relevant `CLAUDE.md` (and `DESIGN.md` for visual changes) in the same commit.
4. **Final verification.** `bun run test` green at HEAD; project builds clean. Clean up any dev servers/processes you started.
5. **Report.** End with:
   - **Fixed** — bullet list of what you changed, with commit hashes.
   - **Judgement calls** — defaults you chose that the user might want to override.
   - **Needs a decision** — only genuinely ambiguous items, each with options and your recommended choice (recommended option first). Empty is the good outcome.

## Important
- This pass writes code and commits — it is NOT read-only. (For a read-only check, use `/audit`.)
- Never weaken or delete a test just to make the suite pass. Fix the cause.
- Don't skip the fix step and just produce a list — fix what's safe, then list the rest.
- If `temp/` exists it's reference material — read from it, never modify it.
