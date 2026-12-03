# Zennly Marketplace tracker

> **Generated from Plane by `/project-pm sync`. Do not edit by hand.** Plane (project **Zennly Marketplace**, key
> `ZMKT`) is the source of truth; this file is a read-only snapshot for everyone in the repo. Never copy
> anything from this file back into Plane. Stale or conflicted? Run `/project-pm sync`.

Last synced: **2026-12-03** by Project Manager · 8 open tickets (epics excluded: ZMKT-2, ZMKT-3, ZMKT-4, ZMKT-5, ZMKT-6, ZMKT-7)

---

## How we track work (HARD RULE for every developer)
See the Plane section in `CLAUDE.md`. In short: every piece of work has a `ZMKT` ticket before it starts, no
duplicates, this file is the only to-do list, branches are `feature/ZMKT-n-short-name`, PR to `main` titled
`ZMKT-n: what it does`, push and merge only on Sadin's OK, Done means live on `main`.

Old ids: tickets moved from ZNLY keep their old number in branch and commit names only. Mapping is in
`.claude/skills/project-pm/plane.md` (ZNLY-400→ZMKT-8, 360→9, 350→10, 349→11, 348→12, 346→13, 343→14, 339→15, 338→16, 337→17, 333→18).

---

## Flags from the last sync
- **Open PRs without `ZMKT-` in the title:** none (0 open PRs).
- **Urgent/high with no owner:** none.

## In progress
| Ticket | Owner | Priority | What |
|---|---|---|---|
| ZMKT-27 | Sadin | high | .gitignore hides CLAUDE.md, tasks/ and .claude/: allow the process files so they track normally |

## In review / on stage
| Ticket | Owner | Priority | State | What |
|---|---|---|---|---|

## Todo
| Ticket | Owner | Priority | What |
|---|---|---|---|
| ZMKT-28 | Sadin | high | Developer onboarding for zennly-marketplace: INSTALL.md, Node version pin, team access |

## Waiting on owner
| Ticket | Owner | Priority | What |
|---|---|---|---|

## Backlog
| Ticket | Owner | Priority | What |
|---|---|---|---|
| ZMKT-17 | — | medium | Marketplace follow-ups: booking confirmation to the customer (email/SMS), multi-service + group + staff choice, link marketplace user id, track login_with_pin + users grant (Anish 337/338) as migrations |
| ZMKT-29 | — | medium | CI: check that every PR title starts with ZMKT-n |
| ZMKT-14 | — | low | Marketplace tech follow-ups: separate lookup secret on the marketplace side, email-sync 22023 → 400, listing-card prices/search refreshed from bookX |
| ZMKT-23 | — | none | Standing: review and merge SuperRank Action Center batch PRs (action-center/batch-*) |
| ZMKT-25 | — | none | Archive obsolete docs/integrate-zennly-phase-2.md and phase-3.md (old mirror approach) |
| ZMKT-26 | — | none | Untracked temp_ss/ and supabase/ in the repo: decide where they live; never commit them |
