# V2 progression knowledge audit

**Observed:** 2026-08-17  
**Decision use:** whether the current world model is trustworthy enough to
optimize Kappa, Lightkeeper, story-ending, prestige, or custom-task speedruns.

## Answer first

The remediation slice is trustworthy for regular PvP story-ending and prestige
compilation, but **ordinary trader tasks are not yet safe for authoritative
goal-impact scoring**. Overlay 1.66 is pinned to immutable commit `29eaf502`,
hash-checked, and deterministically applied over the active snapshot. The Ticket
has been rebuilt from Wiki revision 346748 as 145 branch-aware objectives. The
stricter story audit verifies all ten chapters. A new task-wide Wiki audit found
275 blockers on the active snapshot and 366 on the installed-version candidate;
that candidate remains staged rather than activated. PvE also still has four
prestige-task references absent from its task plane.

## Grain and authority

The audit grain is one mode-specific task, objective, dependency edge, story
node, or prestige requirement at a pinned game-data version. The intended use
is deterministic goal closure and route-impact scoring—not a general Wiki
mirror.

| Concern | Authority / role |
|---|---|
| Player completion state | TarkovTracker, fed by the single TarkovMonitor writer |
| Base IDs and world rows | active json.tarkov.dev snapshot |
| Known corrections, story bindings, prestige, seasonal additions | pinned `tarkov-data-overlay`, with its proof links |
| Human-readable mechanics and discrepancy evidence | official EFT Wiki via cached MediaWiki reads |
| Personal effort and outcome | local Raid Ledger and explicit Review |
| Final score and route | this project's deterministic goal compiler and planner |

## Baseline before reconciliation

`corepack pnpm knowledge:audit` and its PvE variant produced:

| Check | Regular | PvE | Assessment |
|---|---:|---:|---|
| Tasks | 510 | 506 | informational, snapshot-specific |
| Objectives | 1,494 | 1,465 | informational |
| Direct unlock edges | 603 | 602 | informational |
| Dangling requirement references | 0 | 0 | pass |
| Dependency cycle tasks | 0 | 0 | pass |
| Wiki-link coverage | 100% | 100% | presence only; not correctness proof |
| Story chapters / stages | 10 / 182 | 10 / 182 | legacy curated representation |
| Canonical chapter/task bindings | 0% | 0% | blocker |
| Canonical stage/task bindings | 0% | 0% | blocker |
| Canonical stage/objective bindings | 0% | 0% | blocker |

Null map coverage is reported but not failed: some tasks and objectives are
legitimately any-map. Correctness must be assessed from objective semantics,
not a blanket non-null rule.

## Remediation result

Pinned source: overlay version 1.66, commit
`29eaf502ab0d5dd63b308a489a18ef110dcaf427`, generated
2026-08-15T08:45:06.002Z. The whole raw artifact and its declared semantic hash
are both verified before it can replace the local pin.

| Check | Regular | PvE | Assessment |
|---|---:|---:|---|
| Active reconciled tasks | 480 | 476 | 32 disabled filtered; 2 prestige tasks added |
| Patched tasks | 289 | 291 | shared + mode + English locale |
| Provenance field paths | 456 | 448 | receipt retained by task ID |
| Removed disabled prerequisite edges | 37 | 37 | visible warning; no dangling graph refs |
| Dangling refs / cycles | 0 / 0 | 0 / 0 | pass |
| Story chapters / objectives | 10 / 489 | 10 / 489 | reconciled canonical plane |
| Distinct story quests | 119 | 119 | separate canonical namespace |
| Canonical story owner bindings | 100% | 100% | pass |
| Canonical story objective IDs | 100% | 100% | pass |
| Sub-quest-backed / chapter-native | 344 / 145 | 344 / 145 | explicit grain distinction |
| Story→task unlock edges / targets | 2 / 1 | 2 / 1 | both edges resolve |
| Cross-plane gate | Batya OR The Ticket → Network Provider - Part 1 | same | explicit `any` semantics |
| Story graph missing refs | 0 | 0 | chapter, exclusivity, ending checks pass |
| Prestige levels / conditions / story requirements | 6 / 53 / 9 | 6 / 53 / 9 | regular source is explicit |
| Prestige missing task/story refs | 0 / 0 | 4 / 0 | PvE blocker |
| Seasonal perks retained | 39 | 39 | data available; planning still parked |

## Live EFT Wiki verification

`corepack pnpm wiki:story-audit` queries the MediaWiki API, records page
revision IDs, parses the current Objectives sections, and compares them with
the canonical overlay without making the live Wiki a runtime dependency.

| Result | Value | Decision |
|---|---:|---|
| Story chapters found | 10 / 10 | pass |
| Chapters verified | 10 / 10 | pass |
| The Ticket objective lines | 145 | current Wiki grain |
| The Ticket canonical/Wiki match | 100% / 100% | pass |
| The Ticket optionality disagreements | 0 | pass |
| Revision-pinned corrections | 3 | Tour/Falling Skies optional; Boreas engine room required |
| Endings found | 4 / 4 | pass |
| Prestige levels found | 6 / 6 | pass |
| Network Provider story alternatives | Batya + The Ticket | pass |

The legacy service path exposed 182 hand-curated stages and required all
non-optional branches. The runtime now serves the reconciled 489-objective
story, evaluates mutually exclusive branches as OR units and conjunctive route
conditions, rejects unknown progress IDs before persistence, and marks any
future Wiki-unverified chapter blocked.

The ordinary tarkov.dev trader-task endpoint contains none of the 119 story
quest IDs because story quests are a distinct canonical namespace. Treating
that as 0% identity coverage was the wrong quality metric. The relevant join
grain is an explicit cross-plane unlock edge. Overlay 1.66 supplies two: Batya
and The Ticket each unlock Network Provider - Part 1. Both resolve to the same
ordinary task and are grouped as one OR gate. No other story↔task edge is
inferred from labels or descriptions.

### Ordinary trader-task verification

`corepack pnpm wiki:task-audit [version]` now queries every linked task page in
batches, pins each MediaWiki revision, parses quest infobox relationships and
Kappa flags, compares objective text and optionality, and writes a reviewable
receipt under `data/overlay/`. Missing pages, infoboxes, prerequisite/unlock
disagreements, Kappa disagreements, and insufficient objective coverage are
blockers rather than silently accepted data.

| Snapshot | Tasks | Wiki pages | Objective match | Blockers | Decision |
|---|---:|---:|---:|---:|---|
| Active `1.1.0.0.46624` + overlay 1.66 | 480 | 381 | 1,077 / 1,451 (74.2%) | 275 | retain only as current runtime baseline |
| Installed-version candidate `1.1.0.1.46777` | 517 | 499 | 1,253 / 1,457 (86.0%) | 366 | staged; activation prohibited |

The candidate contains 37 more active tasks than the current reconciled world,
but a larger row count is not evidence of correctness. Its 366 blockers include
Wiki disagreements in prerequisites, unlocks, Kappa inclusion, objectives, and
missing pages. The overlay manifest is also pinned to the older snapshot, so it
cannot be applied to the candidate without a reviewed rebase.

## Current upstream comparison

The inspected TarkovTracker `main` was release 1.72.2. Its displayed impact is
fundamentally a successor-count heuristic: `taskImpact.ts` counts incomplete
descendants, while dashboard recommendations add fixed bonuses for impact,
trader unlocks, Kappa/Lightkeeper flags, progress, and blockers. This is useful
evidence and a baseline, but it does not calculate the goal-conditional
marginal raids saved or the new cross-map batches created by an unlock.

The inspected `tarkov-data-overlay` distribution reported metadata version
1.66 and contained:

- 10 story chapters and 388 story objectives;
- 344 story objectives carrying `sourceQuestId`;
- 6 prestige overrides with story requirements;
- 313 shared task overrides, 2 task additions, and mode-specific task patches;
- 39 seasonal perks;
- Wiki comparison scripts and evidence links for reviewed corrections.

These figures are observations of the pinned inspection date, not permanent
contracts. Integration must record the overlay version and diff future changes.

## Risks and required controls

1. **Resolved — story/trader namespace ambiguity.** Overlay ownership, branch,
   ending, and prestige references are canonical. The only supplied
   story→trader links are explicit, provenance-bearing unlock edges with OR
   semantics; the system no longer reports separate story IDs as failed joins.
2. **Resolved — The Ticket reconstruction.** Revision 346748 is pinned at
   145/145 objectives, zero optionality disagreement, explicit ending routes,
   case-dependent conditions, and timed/failure outcomes.
3. **Open blocker for PvE prestige.** Four regular prestige-task references are
   absent from PvE. Do not assume those quests exist in PvE without evidence.
4. **High — incomplete runtime goal vocabulary.** The pure compiler now models
   selected endings, staged prestige requirements, and cross-plane OR gates.
   Runtime persistence/UI still accepts only Kappa, Lightkeeper, level, and
   task sets; story progress evaluation and scheduling must land before the new
   goal types are exposed.
5. **Medium — disabled-edge interpretation.** Filtering removed 37 stale edges
   targeting disabled tasks. The exact receipt is preserved and must be diffed
   when either base snapshot or overlay changes.
6. **Medium — misleading “impact.”** Descendant count treats all descendants as
   equally valuable and ignores batch convergence, gates, branch choices, and
   expected effort. Keep it as one feature, never the final score.
7. **Medium — live Wiki drift.** Cache, rate-limit, attribute, and produce a
   reviewable discrepancy report. Do not make live page shape a runtime planner
   dependency.
8. **Open blocker — ordinary task truth.** Keep goal-impact scoring visibly
   provisional while either the task-wide Wiki receipt has blockers or the
   overlay is not validated for the active snapshot. Do not activate
   `1.1.0.1.46777` merely because it matches the installed game version.

## Evidence

- [TarkovTracker repository](https://github.com/tarkovtracker-org/TarkovTracker)
- [TarkovTracker task impact implementation](https://github.com/tarkovtracker-org/TarkovTracker/blob/main/app/utils/taskImpact.ts)
- [TarkovTracker dashboard recommendation implementation](https://github.com/tarkovtracker-org/TarkovTracker/blob/main/app/composables/useDashboardRecommendations.ts)
- [`tarkov-data-overlay` repository](https://github.com/tarkovtracker-org/tarkov-data-overlay)
- [Overlay integration contract](https://github.com/tarkovtracker-org/tarkov-data-overlay/blob/main/docs/INTEGRATION.md)
- [Official Escape from Tarkov Wiki](https://escapefromtarkov.fandom.com/wiki/Quests)
- [Wiki story chapter index](https://escapefromtarkov.fandom.com/wiki/Category:Story_chapters)
- [Wiki The Ticket chapter](https://escapefromtarkov.fandom.com/wiki/The_Ticket)
- [Wiki endings](https://escapefromtarkov.fandom.com/wiki/Endings)
- [Wiki prestige](https://escapefromtarkov.fandom.com/wiki/Prestige)
- [Wiki Network Provider - Part 1](https://escapefromtarkov.fandom.com/wiki/Network_Provider_-_Part_1)
