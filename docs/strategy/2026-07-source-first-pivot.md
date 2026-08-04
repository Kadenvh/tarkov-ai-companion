# Source-first product pivot

**Decision proposal:** build on the TarkovTracker + TarkovMonitor + tarkov.dev
ecosystem instead of competing with its commodity surfaces.

## Verdict

The prior architecture was directionally correct—canonical tarkov.dev IDs,
source adapters, local SQLite, and a read-only TarkovTracker projection—but the
product surface grew too broad. TarkovTracker already provides an excellent
task/hideout/story checklist, needed-items view, team sync, public profiles,
maps, graph view, and manual correction UI. tarkov.dev already owns the game
database, market, maps, crafts, barters, and task data. TarkovMonitor already
turns game logs into progress writes.

The Companion should become the **decision and intelligence layer above those
systems**, not another destination for the same raw views.

## Proposed stack

```text
HERO EFT logs
    │
    └─ TarkovMonitor (single write owner)
             │
             ▼
       TarkovTracker.org ───── tarkov.dev
       progress plane          world-data plane
             │                       │
             └──────────┬────────────┘
                        ▼
              Companion source ledger
              local projection + provenance
                        │
                        ▼
        planner / foresight / debrief / AI coach
```

HERO log access over `V:` remains useful for details TarkovTracker does not
carry, but it should not be required merely to learn which tasks are complete.

## Keep, reshape, retire

### Keep and emphasize

- Tonight's Plan / goal intake and map batching.
- Dependency criticality and unlock-impact reasoning.
- Story-ending and failure-branch foresight.
- “What should I do next and why?” grounded recommendations.
- Post-raid debrief, personal insights, and adaptive planning.
- Source health, freshness, conflict reporting, and patch drift.
- Stream Deck / glanceable controls on Zoe.

### Reshape as upstream-powered views

- Goals and task state become projections of TarkovTracker progress.
- Needed-items and quartermaster features become contextual inputs to a plan,
  not a general-purpose replacement item tracker.
- Maps appear inside a generated raid plan/route, not as a standalone map
  product.
- Story UI should focus on choices, consequences, and endings that upstream
  does not yet explain well.

### De-emphasize or hide by default

- Generic task checklist, generic hideout checklist, item encyclopedia, and
  commodity market views.
- Zoe hardware telemetry presented as if it describes HERO game performance.
- Treating continuous `V:` watching as the progression authority. It remains
  useful for low-latency raid state and supplemental evidence.
- Companion-to-TarkovTracker writes while TarkovMonitor is the write owner.

## Required architectural refinement

Introduce an explicit source ledger around every externally derived state:

```ts
type SourcedValue<T> = {
  value: T;
  source: "tarkovtracker" | "tarkovmonitor-log" | "tarkov-dev" | "local";
  observedAt: string;
  upstreamRevision?: string;
  confidence: "authoritative" | "observed" | "inferred" | "manual";
};
```

The existing source registry and local projection are the right foundation.
The next development slice should expose a unified **sync status + conflict
report** and make the planner consume the reconciled projection, rather than
letting individual views independently decide which source wins.

## Near-term sequence

1. ✅ Add the first source-ledger/reconciliation receipt around TarkovTracker
   progress, expose it to the UI and AI coach, and keep TarkovMonitor as the
   declared write owner.
2. ✅ Validate the real TarkovTracker token and permissions on Zoe.
3. ✅ Make TarkovTracker sync the normal progression refresh path while `V:`
   provides live raid state and supplemental evidence.
4. Consolidate navigation around Next → Raid → Review → System.
5. Add OBS and Stream Deck surfaces on top of the same local state model.
6. Remove duplication that does not improve a planning decision.

## Success criterion

A user who already uses TarkovTracker and TarkovMonitor should gain value in
under five minutes: connect/read progress, choose a goal, receive a
source-cited plan that is better than TarkovTracker's greedy “next actions,”
run raids, and see the plan adapt. They should not have to maintain the same
progress in two places.
