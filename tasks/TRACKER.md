# Zennly Marketplace tracker

> **Generated from Plane by `/project-pm sync`. Do not edit by hand.** Plane (project **Zennly Marketplace**, key
> `ZMKT`) is the source of truth; this file is a read-only snapshot for everyone in the repo. Never copy
> anything from this file back into Plane. Stale or conflicted? Run `/project-pm sync`.

Last synced: **2026-12-03** (first sync, written from `workitem list` because the shared sync script got HTTP 405 from Plane) · 9 open tickets (epics excluded)

---

## How we track work (HARD RULE for every developer)
See the Plane section in `CLAUDE.md`. In short: every piece of work has a `ZMKT` ticket before it starts, no
duplicates, this file is the only to-do list, branches are `feature/ZMKT-n-short-name`, PR to `main` titled
`ZMKT-n: what it does`, push and merge only on Sadin's OK, Done means live on `main`.

Old ids: tickets moved from ZNLY keep their old number in branch and commit names only. Mapping is in
`.claude/skills/project-pm/plane.md` (ZNLY-400→ZMKT-8, 360→9, 350→10, 349→11, 348→12, 346→13, 343→14, 339→15, 338→16, 337→17, 333→18).

---

## Flags from the last sync
- **Urgent/high with no owner:** ZMKT-1 (high, no assignee).
- **Open PRs without `ZMKT-` in the title:** not checked (script did not run).
- Merged to `main` but not yet verified live: ZMKT-8, 9, 10, 11, 12, 16, 18 (all `needs-verification`, state set by the Project Manager).

## In progress
| Ticket | Owner | Priority | What |
|---|---|---|---|
| ZMKT-1 | none | high | Plane workflow setup for zennly-marketplace |

## In review / on stage
| Ticket | Owner | Priority | State | What |
|---|---|---|---|---|

## Todo
| Ticket | Owner | Priority | What |
|---|---|---|---|
| ZMKT-15 | Anish | urgent | Live zennly.io Book hand-off goes to dev-app.zennly.io (bookX STAGING): real bookings invisible to studios |
| ZMKT-13 | Sadin | high | Booking only for live studios (not live → phone only; demo hidden in prod; status failure → not available) |

## Waiting on owner
| Ticket | Owner | Priority | What |
|---|---|---|---|

## Backlog
| Ticket | Owner | Priority | What |
|---|---|---|---|
| ZMKT-17 | none | medium | Marketplace follow-ups: booking confirmation, multi-service/group/staff choice, link marketplace user id, login_with_pin migrations |
| ZMKT-14 | none | low | Marketplace tech follow-ups: separate lookup secret, email-sync 22023 → 400, listing-card prices refreshed from bookX |
| ZMKT-23 | none | none | Standing: review and merge SuperRank Action Center batch PRs |
| ZMKT-24 | none | none | Delete stale branches (all merged into main) after Sadin's OK |
| ZMKT-25 | none | none | Archive obsolete docs/integrate-zennly-phase-2.md and phase-3.md |
| ZMKT-26 | none | none | Untracked temp_ss/ and supabase/: decide where they live; never commit them |
