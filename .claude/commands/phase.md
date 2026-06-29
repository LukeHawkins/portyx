Run phase $ARGUMENTS from PLAN.md.

Instructions:

1. Read PLAN.md and find "Phase $ARGUMENTS".
2. If the phase is not found, tell the user and stop.
3. If all items in the phase are already checked `[x]`, tell the user the phase is complete and stop.
4. Work through each unchecked `- [ ]` item in order, one at a time.
5. For each item:
   a. Announce which step you are starting.
   b. Implement it fully. Read existing code before modifying anything.
   c. Verify the step works — run relevant tests, check compilation, start the dev server if appropriate. Fix any issues before proceeding.
   d. Stage the relevant files (including PLAN.md with the checkbox marked `[x]`).
   e. Commit with a clear imperative message describing what was done. Do NOT add any Co-Authored-By lines or AI attribution.
   f. Announce the step is complete, show the commit hash.
6. If a step fails and you cannot fix it after a reasonable attempt, stop and report the issue clearly. Do not skip steps.
7. After completing all steps, summarise what was done across the full phase.
8. **Harden the phase.** Then run a review-and-fix pass over everything you just built by following `.claude/commands/harden.md` (scoped to this phase): sweep for bugs, convention drift, dead code, simplifications, and test-coverage gaps; fix what's safe (committing each fix), and bring back only genuinely ambiguous decisions with a recommended option for each. Skip this only if the phase made no code changes.

Important:
- One commit per checklist item. Each commit must leave the project in a working state.
- NEVER add Co-Authored-By, Signed-off-by, or any AI attribution to commits. All commits are authored by the git user config only (Luke Hawkins <hi@lukehawkins.eu>).
- Update PLAN.md from `- [ ]` to `- [x]` as part of each commit.
- If a `temp/` directory exists it contains reference material — read from it for context but never modify it.
- After completing a phase (or if stopped mid-phase), kill any running dev servers or background processes you started (e.g. `bun run dev`, `docker compose up`). Always clean up.
- If the work changed architecture, files, prop chains, data flow, or visual design, update CLAUDE.md (and DESIGN.md for visual changes) in the same commit.
