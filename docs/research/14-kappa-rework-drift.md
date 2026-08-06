# Kappa/Collector 1.1 rework — confirmed upstream data drift

**Observed:** 2026-08-04 → 2026-08-06
**Snapshot checked:** `1.1.0.0.46624` (regular + pve), plus live json.tarkov.dev

This is dated evidence, not a roadmap. The forward item lives in `SPEC.md`
(backlog #12); seasonal context is `docs/research/13-seasonal-identity.md`.

## What live 1.1 actually requires for Collector (Kappa)

Officially announced (BSG on X, pre-patch: "the requirements for unlocking the
'Collector' task will be revised. Many side tasks will be removed…"; the
legacy "Kappa Path" achievement is retired once Season 1 begins). The
post-patch wiki (rewritten 2026-08-03/04, then admin-protected) is the best
verified live source:

- Loyalty Level 4 with Therapist, Prapor, Peacekeeper, Mechanic, Jaeger,
  Skier, Ragman
- Scav karma (Fence rep) ≥ +3.0
- Complete: **one of** {Chemical - Part 4 `597a0f56…` | Big Customer
  `597a1715…` | Out of Curiosity `597a1607…`} — this OR-group is exactly the
  known mutually-exclusive branch triad — plus A Shooter Born in Heaven
  `5c0bde09…`, The Tarkov Shooter - Part 4 `5bc480a6…`, and **Sew it Good -
  Part 2** `5ae4495c…`
- **No explicit player-level gate** (wiki edit comment: "level is implied by
  Ragman's LL4"). Press claims of "level 40" and "Sew it Good Part 4" are
  announcement-era; the wiki is post-patch. Treat Part 2 as most-likely-live.

## What the data planes say instead (all verified stale)

| Source | Collector | kappaRequired flags |
|---|---|---|
| Snapshot 1.0.6.5 (pre-patch) | level 45, 70 flat task prereqs, no trader reqs | 257 |
| Snapshot 1.1.0.0.46624 | **byte-identical to 1.0.6.5** | 257 |
| Live json.tarkov.dev regular (08-06) | same | 257 |
| Live json.tarkov.dev pvp-season (08-06) | same (inherited) | 257 |
| TarkovTracker.org | computes Kappa from `kappaRequired === true`; their correction overlay (tarkov-data-overlay v1.55, 08-04) has **no Collector fix** | shows the legacy 257 path |

No issue/PR/commit in the-hideout or tarkovtracker-org mentions the rework as
of 08-06 — upstream focus is entirely on seasonal plumbing.

## Why we do NOT overlay this locally (decision)

tarkov.dev's `taskRequirements` schema (and therefore any same-shaped local
overlay) is an AND-list — **the Chemical-triad OR-group is inexpressible**.
Pinning one branch would falsely hard-block Collector for the two other branch
choices; dropping the group entirely would understate the gate. Trader-LL/rep
requirements as *goal* inputs are equally unrepresentable in the current goal
model. The honest fix is the planner-level remodel (SPEC backlog #12), not a
data patch. Meanwhile the legacy 257-flag goal is over-inclusive but coherent:
those tasks are precisely what feeds trader rep toward LL4, so plans made
today still point in the right direction; only the finish-line definition and
ETA denominator are stale.

**Shipped now:** the `?goal=kappa` ETA target derives from the active
snapshot's `kappaRequired` count at the service route instead of a hardcoded
257 (`parseGoal(raw, kappaTarget)`).

## Upstream watch (exact channels)

1. `the-hideout/tarkov-data-manager` — quest-correction data (open PRs #849
   JSON5 corrections, #852 seasonal data) is where a Collector fix would land.
2. `tarkovtracker-org/tarkov-data-overlay` — `dist/overlay.json`
   `$meta.version > 1.55` containing a Collector entry.
3. Official patch notes (escapefromtarkov.com/news/id/404, JS-walled at time
   of writing) for the definitive Sew-it-Good part number.

## Ecosystem movement recorded in passing (updates research/13 watchlist)

- tarkov-data-manager **PR #848 merged 2026-08-05** — `pvp-season` world data
  framework is now official upstream; content still provisional until #852.
- **TarkovTracker shipped seasonal mode 2026-08-06** (issue #639 closed via
  PR #641; open bug #651 on seasonal profile imports). Their token model is
  per-mode — verify the new seasonal token type before wiring any read.
- api.tarkov.dev GraphQL remains down (their #474); json.tarkov.dev is the
  recommended path — which is what we already use.
