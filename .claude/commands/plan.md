Help plan (or refine) work in PLAN.md. Topic / scope: $ARGUMENTS

This is the "preplan heavily" step. Planning is cheaper than rework — be thorough before any code is written.

Instructions:

1. **Understand the goal.** If `$ARGUMENTS` is vague, ask the user clarifying questions about scope, constraints, and what "done" looks like *before* drafting. Don't guess at product direction.

2. **Read the lay of the land** — CLAUDE.md, STACK.md, DECISIONS.md, and the current PLAN.md — so the new plan fits what already exists and doesn't contradict prior decisions.

3. **Draft a phase** in the PLAN.md format:
   - A short phase heading (`## Phase N — <name>`) with a one-line goal.
   - A checklist of `- [ ]` items, each a single, independently-committable, verifiable unit of work, in dependency order.
   - Each item should be small enough to finish and commit on its own (it maps 1:1 to a commit when run via `/phase`).
   - Note the verification for non-obvious items (what test/check proves it works).

4. **Surface decisions, don't bury them.** If the plan implies an architectural or product choice, call it out and record the chosen option (and the rejected alternatives) in `DECISIONS.md`. Add a per-phase model hint (Opus for design/architecture/tricky logic; cheaper model for CRUD/UI-from-patterns/refactors) where it helps.

5. **Flag risks and unknowns** — anything that needs research, an external account, or a spike before it can be estimated.

6. **Show the draft to the user for sign-off** before writing it into PLAN.md. Once approved, write it in.

Important:
- Plan in `PLAN.md`; record the *why* in `DECISIONS.md`. Keep them in sync.
- No feature creep — if it's not needed for the goal, it doesn't go in the phase.
- Optimise every decision for solo-dev-plus-AI velocity. MVP mindset: ship, validate, iterate.
- Do NOT start implementing. This command only plans.
