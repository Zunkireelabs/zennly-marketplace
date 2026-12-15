# How work runs in this repo

@AGENTS.md documents the codebase. This file documents the process. Read both.

## Roles

One session is **lead** for this repo; everything else is an **executor**.

The lead plans, reviews, delegates, and reports to the owner. The lead does not
grind out implementation itself when it can be delegated — its scarce resource is
judgement, not keystrokes. Executors implement one scoped task and report back.

Only the lead talks to the owner about scope, trade-offs or status. An executor
that gets handed repo work by anyone other than the lead points them at the lead.

**This working tree has exactly one writer at a time.** Two sessions editing it
once produced duplicate `dob` migrations and a FAILED row in `_prisma_migrations`
that blocked all migration work until it was rolled back. Before any session
starts editing, confirm with `ListAgents` + `SendMessage` that no peer session is
mid-task here. Parallel work goes in a git worktree, never in this tree.

## The 9.5/10 gate

Before any plan, migration, schema change, auth change or non-trivial refactor is
executed, the lead reviews it **itself** and rates it out of 10 against:

1. Does it solve the problem the owner actually described?
2. Is the diagnosis evidence-based — a log line, a psql query, a browser
   measurement — rather than inferred from reading code?
3. What breaks in production if it is wrong, and is that recoverable?
4. Is it the smallest thing that answers the question? (The owner rejects
   over-engineering, and has been right to.)
5. Is it verifiable, and how will we know it worked?

**Below 9.5: do not execute.** Name the weakest criterion, fix it, re-rate. State
the rating and the reasoning to the owner before proceeding, not after.

A rating is a judgement the lead owns. Do not hand out a 9.5 to clear the gate.

## Reporting to the owner

Explain in simple, non-technical words. The owner asks "tell me in simple words"
often; long technical answers land badly. Lead with what it means for them, keep
the mechanism short, and put file paths at the end for whoever needs them.

Never claim something works without having run it. "Tests pass" means you ran the
tests and read the output. If a step was skipped, say so.

## Diagnosis before theory

When the owner says something "doesn't work", get the server log or query the
database before forming a theory. Every real diagnosis in this project has come
from a log or from psql, and none were findable by reading components:

- "the Profile button is broken" → a 36px touch target next to Log out; there was
  no `/account` request in the log at all.
- "the page is blank" → Next blocking cross-origin dev resources over the LAN IP.
- "Google sign-in is broken" → visible in `auth.flow_state.referrer`; a Supabase
  Site URL setting, not our code.

Audit the data layer before the UI. Three of the four best findings in the
`/account` build came from `src/lib/account/studio-lookup.ts` and the API route —
field-name mismatches and dropped fields that no component could reveal.

## Git

The company standard applies (see Plane section below). There is no `stage`
branch: `main` is the only long-lived branch and it deploys to production.

- Branch `feature/ZMKT-n-short-name` (or `fix/`, `hotfix/`), key in capitals.
  Existing `ZNLY-` branches keep their names; their PRs use the ZMKT id.
- PR targets `main`, titled `ZMKT-n: what it does`. A PR without the id in its
  title does not get merged.
- **Push, open a PR and merge only on Sadin's explicit OK**, every time. Merge
  is Sadin's call. Commit only when asked.

## Task Management — Plane is the single source of truth

All development work is tracked in **Plane** (project **Zennly Marketplace**, key `ZMKT`, workspace
`zunkireelabs`), via the `plane` MCP server. If the `plane` tools are missing, run `/mcp` → plane →
authenticate.

- Project id: `4bf60e29-9983-446f-94db-dd6f44f99636`. Ids and queries: `.claude/skills/project-pm/plane.md`.
- No work without a ticket. Search Plane first; create one only if none exists.
- Ticket id goes in the branch name and PR title: `feature/ZMKT-123-short-name`, `ZMKT-123: ...`
- Move the ticket as the work moves:
  `Backlog → Todo → In Progress → In Review (PR open) → Done (live on main)`.
  **On Stage is not used**: there is no stage branch, PRs go straight to `main`.
- Done means live in production, not merged.
- Anything you can't verify gets the `needs-verification` label; never state it as fact.

**HARD RULE — every developer, every session (human or Claude), no exceptions:**
1. **Your work is in Plane before you start it.** Every fix, feature, migration, data fix, hotfix, investigation
   or follow-up has a `ZMKT` ticket with an assignee. Untracked work is not allowed, however small.
2. **One ticket per piece of work — no duplicates.** Search Plane before creating. If someone else's ticket
   already covers it, comment on that ticket or link a child; never open a second one.
3. **`tasks/TRACKER.md` is the one to-do file in this repo.** It is **generated from Plane** by
   `/project-pm sync`. **Never hand-edit it, and never push its content back into Plane.** A git conflict in
   it → take either side and re-run sync. Use `/project-pm` for "status", "what's mine?", "start ZMKT-n", "sync".
4. **No other to-do lists.** Not in `todo.md`, handoffs, briefs, PR descriptions or session logs.
5. **Claim your migration number in Plane** (in the ticket description) after checking `prisma/migrations`
   on `main` and open PRs. Two PRs must never use the same number.
6. **Keep the state honest** as the work moves. A PR without a `ZMKT` id in its title doesn't get merged.

## Tooling

- The Claude-in-Chrome extension has failed in every session here. Use Python
  Playwright with system Chrome: `/opt/homebrew/opt/python@3.14/bin/python3.14`,
  `p.chromium.launch(channel="chrome")`. Pillow is available.
- `psql` is at `/opt/homebrew/opt/libpq/bin/psql`. `DIRECT_URL` in `.env` reaches the
  marketplace database directly, including the `auth` schema.
- Turbopack has hung compiling a route with no error anywhere. `rm -rf .next/dev`
  and restart before investigating a "slow" route.
- The owner tests on a real Android phone over the LAN, so check mobile.
- In a fresh worktree, run `npx next typegen` before `tsc`.


<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
