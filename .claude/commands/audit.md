Audit a phase, feature, or area for completeness and drift. Target: $ARGUMENTS

`$ARGUMENTS` names what to audit (e.g. "Phase 4", "auth flow", "the export pipeline"). Omitted → audit the most-recently-touched area.

Goal: a dense, honest status of what was claimed done vs. what is actually true in the code. This is a **READ-ONLY** audit — report, don't fix.

## Steps

1. **Identify the surface** being audited and the files that make it up.
2. **Enumerate what should exist** — from PLAN.md checkboxes, DECISIONS.md, and the relevant CLAUDE.md for that area.
3. **Enumerate what does exist** — read the actual implementation files.
4. **Produce a parity table** — one row per claimed item, columns: `Claimed (PLAN/docs)`, `Actual (code)`, `Status` (done / partial / missing / drifted).
5. **Check the gates** — are the PLAN.md checkboxes for this area honest? Any marked `[x]` that have deltas get called out explicitly.
6. **State the test status** — does `bun run test` pass at HEAD? Note any skipped/failing tests touching this area.

## Output shape

A single message, markdown tables, no fixes applied:

### What's there
List of the relevant exports/files with a one-line purpose each.

### Parity table
Every claimed item, three columns, status marker. Reference exact `file:line` where useful.

### Gate state
PLAN.md checkbox honesty for the audited area — discrepancies called out.

### Recommended next action
One paragraph: what to do to close the remaining deltas before moving on.

## Important
- READ-ONLY. Do not change anything.
- Keep it dense — one line per row, no repetition.
- If something is legitimately deferred (not yet in scope), mark it "deferred", not "missing".
