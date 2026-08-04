# KORD BREACH / EFT 1.1.0 migration evidence

**Observed:** 2026-08-03  
**Local EFT version:** `1.1.0.0.46624`  
**Prior active snapshot:** `1.0.6.5.46189`  
**New active snapshot:** `1.1.0.0.46624`

This is dated evidence, not a roadmap. Current product decisions live in
`NORTH-STAR.md`; forward work lives in `SPEC.md`.

## Official change surface

Battlestate's Patch 1.1.0.0 notes introduce Season 1 **KORD BREACH** and a
separate Seasonal Character on separate servers. The notes describe global and
personal modifiers, permanent cross-mode reward unlocks, a KORD task line, a
shared Battle Pass, reworked side-task distribution and trader requirements,
and disabled insurance in the PvP Season.

Primary source: <https://www.escapefromtarkov.com/news/id/404>  
Accessible discussion mirror: <https://www.reddit.com/r/EscapefromTarkov/comments/1ve4xsb/discussion_1100_patch_notes_kord_breach/>

## Snapshot comparison

Both `regular` and `pve` datasets were downloaded from `json.tarkov.dev`,
diffed against `1.0.6.5.46189`, and validated before activation.

| Measure | Regular 1.0.6 | Regular 1.1 | Assessment |
|---|---:|---:|---|
| Tasks | 510 | 510 | Stable total, 167 changed records |
| Kappa-required tasks | 257 | 257 | Stable |
| Lightkeeper-required tasks | 102 | 7 | Material semantic change; do not force historical count |
| Items | 5,055 | 5,310 | +279 / −24 IDs |
| Traders | 16 | 16 | Loyalty thresholds materially changed |
| Hideout stations | 26 | 26 | Stable total |
| Graph | acyclic | acyclic | Invariant passed |
| Exclusivity sets | 9 | 9 | Invariant passed |

PvE contains 506 tasks and 169 changed task records; its graph and market
invariants also pass. Representative regular changes include lower level gates
for Shaking Up Teller, The Punisher Part 6, and Psycho Sniper; removal of many
historical Lightkeeper-required flags; and altered Network Provider gates.

## Data-quality judgment

- **High confidence:** official season mechanics listed above and the local EFT
  build identifier.
- **High confidence:** snapshot counts, diffs, and graph invariants; they are
  reproducible from committed immutable inputs.
- **Medium confidence:** the new seven-task Lightkeeper flag set correctly
  expresses the intended complete Lightkeeper route. It matches current source
  data and the scale of the official progression rework, but warrants monitoring
  for day-one upstream corrections.
- **Unknown / unsafe to infer:** a stable Seasonal Character identity and
  progression payload across TarkovTracker, TarkovMonitor, EFT logs, and
  tarkov.dev. Existing Companion `regular | pve` modes do not establish this.

## Decision

Regular/PvE planning may use snapshot `1.1.0.0.46624`. Seasonal ingestion stays
disabled until a safe observable source contract exists. Seasonal progress must
never overwrite or be reconciled into the main regular profile. Snapshot
downloads remain inert until explicit both-mode validation and activation.
