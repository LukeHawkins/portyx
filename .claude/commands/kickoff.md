Kick off a brand-new project from this boilerplate. **This is the first thing you run in a fresh fork.** Optional focus / known facts: $ARGUMENTS

The job: interview the user about the project as a whole, agree a complete plan, then **fill in every MD file and preplan every phase** so that from here on the repo runs itself — `/phase 1`, `/phase 2`, … build it, `/goodbye` persists context, `/plan` refines.

Take this seriously and go deep. Planning is cheap; rework is not. Do **not** write a single doc until you genuinely understand the project — and do **not** start building features (beyond the optional Phase 0 scaffold) during kickoff.

---

## Step 1 — Confirm it's a fresh fork

Check the repo still looks like an un-personalised boilerplate (placeholders present, `package.json` name is `ai-boilerplate`, `GETTING_STARTED.md` exists). If it's clearly an established project, stop and ask whether the user really wants to re-kickoff. Confirm the git identity is `Luke Hawkins <hi@lukehawkins.eu>` with no AI attribution.

## Step 2 — Interview the user (the important part)

Ask in focused batches (use the question tool where it helps). Don't guess at product direction — keep asking until you could explain the project back to the user and draft a real phased plan. Cover:

1. **What is it?** One-sentence pitch, and who it's for. What does success look like for the MVP?
2. **The core / the IP** — the one part that must be excellent. (Everything else can be rough first.)
3. **Surfaces** — behind-auth web app? public/marketing site? API? CLI? library? more than one?
4. **Stack** — confirm the boilerplate defaults (Bun · TS · React+Vite · Hono · Biome) or deviate, with reasons.
5. **Optional modules** — Database (Postgres+Drizzle / SQLite)? Auth (hand-rolled Argon2 sessions / social)? SSG? Email? Payments? Anything else?
6. **Hosting** — a self-hosted server (get: project slug, subdomain e.g. `{slug}.example.com`, host ports, whether it needs the DB/backup machinery) or somewhere else? Which domain?
7. **Design direction** — the vibe in a sentence, fonts, colour/accent, dark or light default. (You'll seed `DESIGN.md` from this; lean on `.claude/design-reference/`.)
8. **Constraints & non-goals** — deadlines, must-nots, things explicitly out of scope for the MVP.

## Step 3 — Synthesise and get sign-off

Before touching files, show the user:
- the one-line pitch and target user,
- the chosen stack + optional modules,
- the hosting plan,
- and **the phase list at a glance** (Phase 0 setup → … → MVP), each phase with a one-line goal.

Iterate until they approve. This is the whole-project plan — get it right here.

## Step 4 — Fill in every doc (after sign-off)

Replace every placeholder and write real content. Find them first: `grep -rn "{" --include="*.md" --include="*.json" --include="*.yml" .` — ignore `${...}` shell substitutions and structural JSON/YAML braces; only the `{TOKEN}` and `{prose fill-in}` placeholders need replacing.

**Placeholder legend** (so substitutions are consistent):
- `{PROJECT_NAME}` — human display name (e.g. `MyApp`).
- `{PROJECT}` — slug used in paths, container names, DB name, volumes (e.g. `myapp`).
- `{project}` — lowercase slug used inside URLs/subdomains (e.g. `myapp` in `myapp.example.com`).
- `{PORT}`, `{API_PORT}`, `{slug}`, `{VITE_FOO}` — illustrative examples in `DEVOPS.md`; replace with real values or drop the surrounding example.

- **CLAUDE.md** — real pitch, stack table trimmed to what's actually used, and project-specific context/invariants/"never do X" rules. **Delete the boilerplate quote-block at the top.**
- **STACK.md** — keep the rows that apply, delete the rest, record the reasoning for any deviation and for each optional module chosen (or cut).
- **ARCHITECTURE.md** — system diagram + module map + data flow + key invariants for the agreed shape.
- **DESIGN.md** — identity paragraph, type, colour, space, motion, voice from the interview.
- **DECISIONS.md** — seed it with the foundational decisions made during the interview (stack, modules, hosting, architecture shape), each in the what / why / rejected format. This is real signal, not filler.
- **DEVOPS.md** — real project slug, hostname, subdomain, host ports. If there's no DB, delete the database-backup and migration-crash sections.
- **README.md** — real name, description, quick start (drop the API line if there's no API; drop the DB step if there's no DB).
- **.env.example** — keep only the vars this project actually uses; add any new ones.
- **docker-compose.prod.yml**, **docker-compose.dev.yml**, **.github/workflows/deploy.yml** — substitute the slug/ports/subdomain; remove the postgres service + DB entrypoint if there's no DB.
- **package.json** — set `name`, and wire `dev`/`build`/`test` to the real scaffold.

## Step 5 — Preplan the whole build in PLAN.md (the centrepiece)

Rewrite `PLAN.md` into the **complete phased plan to MVP** — this is the preplanning the user is paying for:

- Keep the Guiding Principles + Model Usage Guide; add the project's north-star test.
- **Phase 0 — Project setup** (scaffold, scripts, lint+test green, first commit).
- Then a phase per coherent chunk of work, in dependency order, all the way to a shippable MVP. For each phase: a `## Phase N — <name>` heading with a one-line goal, and a checklist of `- [ ]` items where **each item is one commit's worth of work** and is independently verifiable. Note the verification for non-obvious items, and add a per-phase model hint (Opus for architecture/tricky logic; cheaper for CRUD/UI-from-patterns/refactors).
- Be thorough but resist feature creep — if it's not needed for the MVP, it goes in a "Later / post-MVP" section at the bottom, not a numbered phase.

## Step 6 — Scaffold Phase 0 (offer)

Ask whether to run Phase 0 now. If yes: scaffold the app (`bun create vite`, an API-only Hono server, Astro, etc.), wire the scripts, and verify `bun run lint` and `bun run test` pass. Follow `/phase` discipline — one commit per item, mark the boxes.

## Step 7 — Clean up and hand off

- Delete `GETTING_STARTED.md` (it documents the boilerplate, not this project).
- Commit the populated docs: `Plan {project}: project docs and phased build plan` (Phase 0 scaffold work, if done, lands as its own per-item commits).
- Tell the user the plan is in place and they can run `/phase 1` to start building.

## Rules

- NEVER add Co-Authored-By / AI attribution. Commits authored by `Luke Hawkins <hi@lukehawkins.eu>`.
- Don't build product features during kickoff — only docs + the agreed Phase 0 scaffold.
- MVP mindset: ship, validate, iterate. Optimise every decision for solo-dev-plus-AI velocity.
- If the user gave enough in `$ARGUMENTS` to skip some questions, skip them — but still confirm your understanding before writing.
