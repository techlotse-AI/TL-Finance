# TL-Project — TL-Finance

> Project tracking file. `VERSION`, `CHANGELOG.md` and git tags say what has
> shipped; this file says what is being worked on. The daily TL briefing reads
> **Next task** and **Due date** from here. The plan is in
> [docs/strategy/ROADMAP.md](docs/strategy/ROADMAP.md); history in
> [docs/strategy/HISTORY.md](docs/strategy/HISTORY.md).

| Field | Value |
|---|---|
| Product | Docker-first, privacy-focused household finance app (Budget / Analyze / Optimize) |
| Repo | `techlotse-AI/TL-Finance` |
| Released version | v0.9.5 (2026-09-21, tag on `9d90006`). **v0.9.6 prepared** (2026-12-06): security hardening, dependency refresh, household invitations, plus the sprint 1 work, the release workflow and the de-risk glide path, in one PR awaiting owner review |
| Deployment | Production-ready self-host: versioned, vulnerability-gated Docker Hub images; public-auth, rate limiting, scheduled backups, runbooks |
| Target | **1.0.0 public self-host release on 2026-10-28**, six weekly sprints, one PR and one tag per sprint |
| Tracking owner | Ruan |

## Next task

**v0.9.6 awaiting review/merge.** One PR carries the security-audit fixes,
the dependency refresh, household invitations, sprint 1 (paid plans off the
surface, real-terms toggle), the `workflow_dispatch` release job and the
de-risk glide path (#70). Owner: approve and merge it, then release v0.9.6
from the Actions UI (CI workflow, "Run workflow" on `main`, version `0.9.6`).
Redeploy with the new required settings listed in the CHANGELOG 0.9.6 note.
The sprint tags after this keep their roadmap numbers (v0.10.0 onward).

## Due date

2026-09-25

## Sprint calendar

| Sprint | Due | Tag | Headline |
|---|---|---|---|
| 0 | 2026-09-18 | v0.9.5 | Dependency refresh, release unreleased work |
| 1 | 2026-09-25 | v0.10.0 | Remove paid plans from surface; inflation toggle |
| 2 | 2026-10-02 | v0.11.0 | De-risk glide path (#70); Frankly/VIAC import; FNB CSV flip |
| 3 | 2026-10-09 | v0.12.0 | Plan dashboard part 1: snapshots, assumptions, shell |
| 4 | 2026-10-16 | v0.13.0 | Plan dashboard part 2: trend, goals, recommendations; Saxo import |
| 5 | 2026-10-23 | v0.14.0 | Self-host guide, user guides, fix findings |
| 6 | 2026-10-28 | 1.0.0 | Stabilise, license tidy, release |

## Status log

- 2026-12-06 — **v0.9.6 prepared.** Security audit findings fixed (startup
  secret validation, invitation-based membership, proxy-aware client IP,
  atomic token and two-factor claims, encrypted platform backups, nonce CSP,
  request and import limits), all dependencies current with a clean audit,
  PR #151 and draft PR #124 folded in, the open Dependabot PRs superseded.
- 2026-09-22 — **v0.9.5 released** (tag on `9d90006`, images published,
  Trivy clean). **Sprint 1 delivered**: paid plans removed from the surface
  (locked-tier pages, upgrade badges, admin tier-assignment UI gone;
  entitlement checks, `TierEntitlement` model, admin API kept); real-terms
  toggle shipped for Pillar 3a and retirement readiness (pension-vehicle
  projections, goals, debt payoff and balance forecasts deferred — see
  ROADMAP.md's sprint 1 scope note). Full gate green: typecheck, lint, 333
  tests, build. PR #151 (release-from-Actions workflow, sprint 0 follow-up)
  still open awaiting review.
- 2026-09-16 — **Plan agreed.** Public self-host 1.0.0 in six weekly sprints;
  paid plans removed from the surface, entitlement code kept; must-haves are
  the Plan dashboard with net-worth trend, de-risk glide path and inflation
  toggle; passkeys and other candidates deferred past 1.0.0. Owner supplies
  Frankly/VIAC, Saxo and FNB CSV fixtures by sprint 2 and tests each release
  on a real deployment. Documentation cleanup merged (PR #139).
- 2026-07-18 — v1 plan realignment (superseded; see HISTORY.md).
- 2026-07-16 — v0.9.3 and v0.9.4 released same day; FNB PDF import shipped.
- 2026-06-27 — v0.9.0 released; Phase D complete.
- 2026-06-14 — v0.5.0: first tagged, vulnerability-gated container release.
- 2026-06-06 — Repository bootstrapped; v0.1.0 Budget tier.
