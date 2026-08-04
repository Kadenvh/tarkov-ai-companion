# SPEC-1 — Planner MVP (the moat)

> Phase spec derived from [SPEC.md](../../SPEC.md) modules **M3.1–M3.6**. Status: **COMPLETE**; mission-intelligence feedback loop validated 2026-08-01 and KORD BREACH snapshot revalidated 2026-08-03.

## Objective
Turn the world model into *decisions*: given player state + goals, output per-raid task batches, an XP/level projection, and irreversibility warnings — the capability no existing tool ships.

## Scope (`packages/planner`)
Player-state model, availability engine, goal resolution, the Raid Director solver, XP simulation, and the Foresight Guard.

## Deliverables & status
| ID | Deliverable | Status |
|---|---|---|
| 1.1 | `PlayerState` schema (TarkovTracker-shaped) + `SimState` | ✅ |
| 1.2 | `LevelCurve` (XP↔level over 79-row curve) | ✅ |
| 1.3 | Availability engine: level/faction/prereq(complete·failed·active)/lock-out semantics | ✅ |
| 1.4 | Goal model (kappa · lightkeeper · level · tasks) + prerequisite closure | ✅ |
| 1.5 | **Raid Director**: free/any-map/pinned classification, map batching, inspectable value-per-effort scoring, rolling horizon, XP-driven relevel | ✅ |
| 1.6 | Level-stall diagnostics (goal tasks blocked only by level) | ✅ |
| 1.7 | **Foresight Guard**: task exclusivity warnings + story ending reachability | ✅ |
| 1.8 | Demo CLI (`tsx src/cli/demo.ts <level>`) | ✅ |
| 1.9 | Web Raid Route surface | ✅ |
| 1.10 | **Quartermaster** (acquisition planner, M3.5) + market loaders in data-core | ✅ |
| 1.11 | Quartermaster demo CLI (`tsx src/cli/quartermaster-demo.ts <level>`) | ✅ |
| 1.12 | Review-confirmed effort evidence, Plan Hit Rate, opt-in calibration, and ranked raid alternatives | ✅ |
| 1.13 | Task-value receipts (completion, XP, downstream/direct unlocks, Kappa/LK) and per-map active opportunity counts in API/UI | ✅ |
| 1.14 | Discounted one-raid route lookahead with unlock/free-task/gate receipts and Raid Route summary UI | ✅ |

## Acceptance (met for core)
- Planner tests are green on active snapshot `1.1.0.0.46624`: level curve round-trips (flea gate @15), Kappa closure ⊇ 257, fresh-account availability respects level gates, Director produces map-compatible multi-task batches toward Kappa with XP-driven leveling, and exclusivity + ending-reachability warnings fire.
- Demo produces a coherent Kappa route from level 1: Ground Zero starters (Saving the Mole first — it unlocks 95 downstream goal tasks) → Woods (Debut/Shortage/Introduction) with any-map Jaeger shooter quests folded in as fillers → map-by-map thereafter.

## Design decisions
- **Greedy + one-raid lookahead**, not exact optimization. Precedence-constrained orienteering is NP-hard; each candidate combines immediate effort-adjusted utility with 50% of its best projected next raid. The bounded projection simulates completion, free-task cascades, XP, and newly available goal work without turning the solver into an opaque beam search. Rolling-horizon replanning corrects the route after real evidence arrives.
- **Three task classes** because `map: null` ≠ "no raid": `free` (no in-raid objective → drained for unlock cascade), `anyMap` (in-raid, unpinned → folded into any raid as fillers), `pinned` (batch anchor).
- **Criticality = downstream goal-task count** via memoized reverse reachability — this is why the solver front-loads unlock-heavy tasks automatically.
- **Value and effort are separate.** Raw task value is the inspectable sum of
  completion, XP, and downstream-goal components. Expected raids comes from
  objective structure and opt-in reviewed calibration. Candidate utility is
  raw value divided by expected raids, so difficult work is not mislabeled as
  worthless and a crowded map wins only when its compatible work matters.
- **Objective-aware effort.** Planned tasks carry `intent`, baseline and
  calibrated `estimatedRaids`, remaining targets, loadout/environment
  constraints, confidence, and the evidence basis. The conservative baseline
  remains available. Personal pace uses Laplace-smoothed expected-vs-actual
  Review evidence only after three matching attempts and only after explicit
  opt-in. Unreviewed raids never count as misses.
- **Ranked alternatives.** The chosen batch carries the next two candidate
  maps/batches, score delta, estimated effort, and expected raids saved. The UI
  keeps these collapsed until the player asks “why this raid?”

## Quartermaster (M3.5) — `src/quartermaster.ts` + `data-core/src/market.ts`

`buildAcquisitionPlan(graph, market, plan, state, opts?)` → **CONTRACTS §7 `AcquisitionPlan`** (binding shape, followed exactly).

**Market loaders** (`@tac/data-core` `loadMarket(mode, ref?)`): items (flea avg/low prices, per-item flea level gate = max(global 15, `minLevelForFlea`), `noFlea` ban flag, rouble-normalized trader buy/sell offers), barters, crafts (tool inputs flagged as returned-not-consumed), traders with loyalty ladders, and hideout stations with FIR-flagged item requirements. Lenient zod — bad rows skipped into `Market.issues`, never fatal. Shapes and minimum coverage floors are verified against the explicitly active snapshot; exact counts are patch evidence, not API contracts.

**Need collection.** For the plan's first N raids + free hand-ins:
`giveItem` / `plantItem` / `findItem` objectives, objective-required keys,
consumable marker items, permitted weapons, and valid worn-equipment
combinations (counts, FIR flags, any-of candidate lists collapsed to the
cheapest candidate or combination). Keys and equipment are reusable and
therefore counted once. `findItem` paired with a same-task `giveItem` (131
same-task pair counts once. Optional objectives are excluded by default.
Weapon-mod matrices remain outside this pass because they require compatibility
and build validation rather than simple item selection.

**Route enumeration & selection.**
- *flea* — gated on `max(global unlock 15, per-item gate)` read from data; banned items excluded.
- *trader cash* — best offer per trader; gated on derived LL (level+rep via snapshot ladders; `requiredCommerce` ignored — not observable) and `taskUnlock` vs completed tasks.
- *barter* — cost = Σ input purchase prices × ceil(count/outputCount); one recursion level (inputs priced by direct purchase only); unbuyable inputs flag "must be found in raid" and block feasibility; 3 cheapest kept.
- *craft* — station+level gate (strict when `opts.hideoutLevels` given, else assumed-built with `assumed:hideout-built` reason), input costs excluding tools, duration in minutes.
- *find-in-raid* — the ONLY route for FIR needs (purchases aren't FIR; crafts are, so feasible crafts appear as FIR alternatives); routed to a planned raid whose map matches a find location (task map / objective zones), else the earliest raid, with `raidIndex`.

Primary = cheapest **feasible** route at current player state; everything else lands in `alternatives`. Every item carries machine-readable `reasons` (M3.6): `needed-by:raid-N`, `route:<kind>:cheapest-feasible`, `skipped-cheaper:<kind>:<gate>`, `blocked:<kind>:<gate>`, `fir-required`, …

**Craft schedule.** Crafts ordered so outputs are ready before the raid that needs them: `startBy: "before raid N"`, earlier raids first, longest crafts first within a raid.

**Acceptance (met).** 36 planner tests and the mission-evidence/service/web
contract suites are green. Coverage includes 15 quartermaster tests, 3 economy
preparation tests, 5 effort tests, 13 Director/goal/foresight tests, real-snapshot floors (>500 barters, ≥200 crafts),
level-5-vs-40 + LL gate fixtures, FIR-never-flea/trader, barter arithmetic,
craft-schedule ordering, hideout gating, objective progress,
key/marker/equipment selection, findItem dedupe, and a real Kappa-plan smoke
test asserting internal consistency.

**Known deviations/limits (documented):** trader LL is an upper bound (commerce spend unobservable until state-engine tracks it); `taskUnlock` checks use current `completedTasks`, not tasks completed mid-plan (conservative); currency hand-ins get a synthetic cash route at face value; barter/craft input FIR status of the *inputs themselves* is not modeled beyond the unbuyable flag.

## Known limitation (documented, not a bug)
- Dependency lookahead remains optimistic so the rolling horizon can discover
  unlock chains. The displayed level projection is conservative for multi-raid
  objectives, but no-raid item/build tasks can still require money, parts, or
  manual turn-in before their XP is real. Quartermaster exposes those inputs
  and reconciles explicit total/FIR ownership, but inventory remains assisted
  capture rather than an observable live stash.
