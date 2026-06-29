Review the current conversation and persist any important context to repo-local MD files before the context closes.

Instructions:

1. **Scan the conversation** for decisions, patterns, fixes, or architectural knowledge that a future session would need.

2. **Categorise** each item:
   - **Architectural or product decision** → append to `DECISIONS.md`
   - **Component/module behaviour change** → update the relevant `CLAUDE.md` (root, or a workspace's own)
   - **Cross-cutting pattern or data-flow change** → update the "Cross-Cutting Patterns" section of the relevant `CLAUDE.md`
   - **Infrastructure / hosting / deploy change** → update `DEVOPS.md`
   - **New convention or rule** → update `.claude/CONVENTIONS.md`
   - **Command / gotcha** → update `.claude/COMMANDS.md`
   - **Visual/aesthetic change** (theme colours, layout patterns, UI component styles, animation, new visual patterns) → update `DESIGN.md`
   - **Scope / plan change** → update `PLAN.md`

3. **Skip** anything already captured by the code diff itself (obvious bug fixes, renamed variables) or already documented.

4. **Write concisely.** Each entry is 2–5 sentences max. Include the *what*, *why*, and *where* so a future session doesn't need to re-derive it.

5. **Show the user** a short summary of what you saved and where, so they can sanity-check before closing.

Important:
- Save to **repo files only** (not device-local `~/.claude/` memory). The goal is full context portability across machines and forks.
- Do NOT create new standalone files unless the information genuinely fits no existing doc. Prefer appending to existing sections.
- Do NOT pad entries — if nothing worth saving happened, say "Nothing to persist" and stop.
