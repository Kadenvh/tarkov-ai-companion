# Tarkov AI Companion — Architecture & Course of Action
### Design Document · v1.5 · 2026-08-03

> **Renamed:** product is now **tarkov-ai-companion** (was working-name "Sherpa"). This doc is the architecture deep-dive beneath the foundation trio: [VISION.md](../VISION.md) · [NORTH-STAR.md](../NORTH-STAR.md) · [SPEC.md](../SPEC.md) (the build contract — supersedes §6/§8 below where they differ).
> Full research backing this doc: [`docs/research/`](research/) (verified reports, live-checked 2026-07-11 / refreshed 2026-07-16).
>
> **v1.2 (2026-07-16):** product reframed as **"The Coach"** (proactive, not passive); three structural layers added — **Connectors (M9)**, **Sources (M10)**, **Desktop shell (M11)**. See §3.1. The five planes below still hold; §3.1 layers *front* and *package* them.
>
> **v1.3 (2026-08-01):** map selection is progression-derived and Review is
> reduced to sparse durable evidence. EFT/tarkov.dev map identity is reconciled
> before plan snapshots or Review objective filtering.
>
> **v1.4 (2026-08-02):** Stream Deck is a first-party local control adapter,
> not a parallel UI. It reaches Electron through a narrow loopback bridge and
> reuses Sync, live raid pulse, Raid Panel, and Review contracts.
>
> **v1.5 (2026-08-03):** patch data now follows an explicit
> stage → diff → validate → activate pipeline. KORD BREACH regular/PvE world
> data is active; the Seasonal Character is deliberately held outside the
> existing profile model until its identity is observable through safe sources.

---

## 1. Thesis

### Product center: the Raid Ledger

The durable product is the player's longitudinal evidence set, not any single
planning screen. Each completed raid is exposed as a versioned observation
joining the automatic raid record with position, quest, performance, and
connector evidence. Review adds only durable signals unavailable or unreliable
in EFT logs: outcome, raid XP, duration correction, map-valid objectives
advanced, reusable tags, and notes. Raid-start plan snapshots preserve expected
objectives after the planner moves on; EFT log aliases are resolved to canonical
tarkov.dev map IDs before compatibility checks.

`GET /api/ledger` returns observations plus capture coverage.
`PUT /api/ledger/:raidId/review` atomically records outcome and reviewable
manual evidence for one raid. Raw source tables remain authoritative; the
ledger is a reproducible joined view over those sources. Planning, coaching,
overlays, and streaming surfaces consume this evidence rather than defining
the product.

Every Tarkov tool answers **"what exists?"** (tarkov.dev), **"what have I done?"** (TarkovTracker), or **"what is this worth?"** (RatScanner, tarkov-market). **Nobody answers "what should I do next?"** — and that's the only question a progression-driven player actually has.

The verified gap (see [gap analysis](research/04-competitive-gap-analysis.md)): every shipped "optimizer" is a filtered topological sort. No per-raid task batching, no XP/level simulation, no irreversibility foresight, no plan-tied acquisition lists, no adaptive replanning. The one AI product (tarkov.ai) is metered chat with zero grounding in player state. The data to build all of this exists, free, in one API. **The solver and the AI layer are simply unbuilt. We build them.**

Tarkov AI Companion = **a local-first companion service** that (a) passively reconstructs your player state from game logs, (b) runs a real optimizer over the full task/hideout/story graph, and (c) puts an AI copilot on top that briefs, explains, and replans — raid by raid.

## 2. Product pillars (the five unserved capabilities)

1. **Raid Director** — constraint optimization over the task DAG producing per-raid batches and the next two ranked alternatives. Objective = minimize raids/hours to the goal set while respecting map-valid objectives, gates, objective/loadout constraints, downstream unlocks, reviewed observed effort, and irreversible branches. Map is a consequence of valuable work, not a preference input. Personal calibration is inspectable, opt-in, reversible, and never treats an unreviewed raid as failure.
2. **State Engine** — TarkovTracker progression projection plus optional on-demand log enrichment (raid detection, quest transitions, flea sales, mode/profile), historical backfill, and XP estimation. TarkovMonitor owns tracker writes; local SQLite owns goals, planning state, and evidence TarkovTracker does not expose.
3. **Foresight Guard** — irreversibility warnings encoded from failConditions + curated story data: "Accepting *Big Customer* fails *Chemical Part 4* forever"; "This Ticket choice locks you out of Savior"; "Advance Mechanic's main line and your LK alternate expires."
4. **Quartermaster** — plan-tied acquisition: for the next N raids' needs, the cheapest feasible path per item (flea @ level gate vs trader vs barter vs craft), craft scheduling, FIR routing, and a profile-scoped manual economy projection. Total/FIR ownership produces honest shortages; budget and required-equipment replacement exposure show whether the queue is affordable. This assisted capture does not claim a live stash feed or replace Rat Scanner.
5. **AI Copilot** — Claude on top of the solver: natural-language goals ("Kappa + Savior before I prestige, I hate Lighthouse"), per-raid briefings, post-raid replans triggered by log events, explanations with receipts. The solver provides ground truth; the LLM narrates, adapts, interfaces. **Grounded, never guessing.**

## 3. Architecture

```
┌────────────────────────────────────────────────────────────────────┐
│  DATA PLANE (world knowledge, refreshed per patch + 5-min prices)  │
│  • json.tarkov.dev (primary; GraphQL frozen/maintenance)           │
│  • Curated story dataset (wiki MediaWiki API + prior tsx artifact) │
│  • Immutable patch snapshots + diff/validate + ACTIVE pointer      │
└──────────────┬─────────────────────────────────────────────────────┘
┌──────────────▼─────────────────────────────────────────────────────┐
│  STATE PLANE (player knowledge, local-first, per profile PvP/PvE)  │
│  • SQLite modeled on TarkovTracker schema (tarkov.dev IDs,         │
│    {complete,failed,timestamp}, counts, progressEpoch)             │
│  • Watcher service: log tail (quest 10/11/12 events, raids, flea)  │
│    + screenshot position + "read past logs" backfill               │
│  • XP estimator (task XP + raid heuristics + manual calibration)   │
│  • Manual/OCR capture for the log-invisible: hideout, trader rep   │
│  • Scheduled/on-demand TarkovTracker read + reconciliation receipt │
│    (TarkovMonitor remains the only progression write owner)        │
└──────────────┬─────────────────────────────────────────────────────┘
┌──────────────▼─────────────────────────────────────────────────────┐
│  PLANNING PLANE (the moat)                                         │
│  • Graph solver: goal-set → per-raid batches (see §5)              │
│  • XP/level simulator: predicted level curve, gate-stall detection │
│  • Irreversibility guard: failConditions + story decision graph    │
│  • Acquisition planner: buy/barter/craft/FIR-find w/ timers        │
└──────────────┬─────────────────────────────────────────────────────┘
┌──────────────▼─────────────────────────────────────────────────────┐
│  AI PLANE                                                          │
│  • Claude (Agent SDK service or API): briefings, NL goal setting,  │
│    post-raid replan narration, "why this order" explanations       │
│  • Event-driven: raid-end log event → replan → notify              │
└──────────────┬─────────────────────────────────────────────────────┘
┌──────────────▼─────────────────────────────────────────────────────┐
│  SURFACES                                                          │
│  • Local web app: Next → Raid Workspace → System                 │
│  • Native compact Raid Panel + timestamped live raid-pulse input │
│  • Goals/story, acquisition, map, diagnostics, contextual Coach  │
│  • tarkov.dev map remote-control socket (live position, no overlay │
│    risk) · optional Discord/phone push via n8n                     │
└────────────────────────────────────────────────────────────────────┘
```

**ToS stance (non-negotiable):** read-only on logs/screenshots/configs; no process access, no injection, no input automation, no game-file modification; overlays only as separate windows if ever; in-raid info gated behind the user's own screenshot keypress. This is the RatScanner/TarkovMonitor risk class — 5+ years, zero proven bans.

## 3.1 Layers added in the Coach foundation (2026-07-16)

Since v1.1 the product was reframed as **"The Coach"** — proactive, not passive — and three structural layers were added ([SPEC-8](spec/SPEC-8.md) / [SPEC-9](spec/SPEC-9.md) / [SPEC-10](spec/SPEC-10.md); wired per [CONTRACTS](spec/CONTRACTS.md) §5.6/§5.7). They *front* and *package* the five planes above rather than replace them.

- **Sources (`@tac/sources`, M10)** — one disciplined client fronting the DATA PLANE: cache-first TTL + conditional 304s, a quota ledger, retry/backoff, and a live status surface (`GET /api/sources/status`, WS `source.status`). **TarkovTracker-read pivot:** since the user runs TarkovMonitor→TarkovTracker, TT is *read* as the live progress source (GP scope), not written — so the STATE PLANE's log watcher becomes enrichment (objective counts, perf, story) rather than a competing writer, and we never contend on TT's shared 100/day write quota.
- **Connectors (`@tac/connectors`, M9)** — a sibling I/O layer for the user's *local* tools, capability-first (`game-config`, `keyboard-actuation`, `audio-mix`, `gpu-3d-profile`, `perf-telemetry`, `manual-capture`). Registration refuses anything above T1; reads default-on, writes opt-in + reversible (backup-first, game-closed). Generalizes the old hard-wired M6 environment adapters and is the plugin seam for the H3 community track. Provenance-tagged readings feed config↔outcome attribution (M6.3).
- **Dual-PC experiment plane (M6.5)** — cross-profile evidence uses a dedicated
  global SQLite WAL store. HERO will own local sampling, aggregation, privacy
  transforms, bounded spooling, and outbound transport; ZOE owns paired mTLS
  acceptance, durable idempotency, analysis, and UI. The normal Companion API
  never becomes a remote-management channel, and mapped drives are not a
  telemetry transport.
- **Desktop shell (`apps/desktop`, M11)** — Electron packaging: one installable Windows app (`.exe`/`.msi`) whose main process spawns the existing service+agent as sidecars and renders the service's own web UI. The AI PLANE is now framed as *coaching* (plan → debrief → speak up when a choice matters), fed by connector/source provenance.
- **Stream Deck (`apps/streamdeck`, M11.4)** — an official Elgato SDK plugin
  talks only to Electron's `127.0.0.1:3140` control bridge. The bridge owns
  window focus and proxies Sync/raid state/pulse requests to Electron's actual
  service port. Dynamic key feedback exposes existing state; it introduces no
  new raid or progression authority.

Connectors and Sources share a provenance envelope + health/registry pattern (to be hoisted to `@tac/shared`). Everything here stays **T0/T1 — no game-process contact.**

## 4. What we do NOT build (leverage list)

| Don't build | Use instead |
|---|---|
| Item/price/task database | tarkov.dev JSON API (free, 5-min prices, verified complete) |
| Interactive maps | tarkov.dev maps + remote-control socket; Map Genie Pro as personal reference |
| In-raid item scanner | RatScanner (reads the same authoritative TarkovTracker progress) |
| Progress editing, imports/backups + squad sync | TarkovTracker.org (progress authority) |
| Log-parsing patterns | Port TarkovMonitor's proven regexes/architecture (GPL — reference the patterns, write our own code) |
| Story wiki content | Fandom MediaWiki API (CC BY-NC-SA 3.0, attribute, non-commercial) + our tsx dataset as seed |

## 5. The solver (core design sketch)

- **Model:** tasks = nodes with gates (minPlayerLevel, trader LL, prereq status incl. `failed`, faction, prestige, keys); objectives = geo-tagged work units (318 have x/y/z zones); maps = bins with fixed overhead (queue+load+raid time); hideout levels = nodes gated on items/traders/skills feeding back bonuses (Intel Center → quest money/XP boost matters!).
- **Objective function:** minimize expected raids (or hours) to reach goal-set G ⊆ {Kappa-257, ending E, LK-102, hideout-max, level L}. Map candidates emerge from compatible active objectives. Task value is kept distinct from effort: completion + XP + downstream goal criticality describe why work matters; objective structure and reviewed pace estimate how many raids it costs. Utility is value per expected raid.
- **Approach:** exact optimization is NP-hard (this is close to a precedence-constrained orienteering problem); a **greedy + discounted one-raid lookahead heuristic with simulated XP** ranks every compatible task by its effort-adjusted receipt, batches up to eight, plans a rolling horizon of ~5 raids, and replans after every raid event. Candidate ranking includes half of the best next raid's utility, so an unlock-heavy opener can beat a superficially stronger immediate batch. The API/UI expose the selected map sequence, immediate/follow-on score reconstruction, newly available raid work, free-task cascades, relevant level thresholds, compatible/pinned/any-map counts, and each task's value facts. Deterministic TypeScript remains authoritative; property-test against KappaQuests' known-good counts (257 kappa, 102 LK).
- **Critical-path analytics:** identify bottleneck chains (e.g., level-45 Collector gate, Jaeger rep repair after Chemical −0.01 choices), surface "XP surplus/deficit vs gate" continuously.

## 6. Current architecture status

The TypeScript monorepo, snapshot/data layer, state projection, objective-aware
planner, Quartermaster, service, Electron shell, and Next → Raid Workspace →
System UI are implemented and running on Zoe. TarkovTracker owns progression,
TarkovMonitor owns log-derived writes, and the Companion consumes both without
duplicating their tracker/reference surfaces.

The active product loop is:

1. Reconcile progression and raid evidence.
2. Select one primary mission plus compatible progress.
3. Reconcile explicit total/FIR ownership, then prepare the remaining items,
   keys, markers, weapons, and worn equipment within budget/loss limits.
4. Observe the raid without touching the game process.
5. Debrief, explain deltas and provenance, then replan.

The closed mission-intelligence loop is:
`plan snapshot → raid → explicit Review → route accuracy/objective conversion/effort evidence → opt-in calibration → replan`.
The deterministic planner remains authoritative; the Coach may narrate this
evidence but cannot invent observations or silently enable calibration.

Route evidence has two layers. Capture quality reports how many evaluable plan
snapshots received a Review. Performance reports raid plan hits, expected
objective conversion, and advances per reviewed raid only inside that reviewed
set. Recent evidence remains inspectable, while repeated map/task bottlenecks
use a smoothed rate and low-N flag. This prevents missing annotations from
becoming false failures and prevents a handful of raids from silently steering
the planner.

Coach narration now has an explicit evidence-first boundary:
`service reads → typed packet → deterministic fallback → optional model prose`.
The briefing packet binds plan, preparation/economy, foresight, and progression
freshness. The debrief packet binds the completed Ledger observation, raid-start
plan snapshot, explicit Review, progression freshness, and next prepared raid.
Both packet and source tags are returned to the UI. Model authentication can
improve phrasing but cannot determine which facts are collected or make the
workflow unavailable.

The closed preparation loop is:
`planned requirements → feasible routes → explicit ownership/FIR reconciliation → shortage + budget/risk receipt → player confirmation`.
Preparation state is local SQLite metadata scoped to the active profile.
TarkovTracker and TarkovMonitor remain untouched; market and craft facts stay
derived from the tarkov.dev snapshot.

Raid Preparation now also projects incomplete ordinary-task objectives by map.
The projection is derived on request from the same canonical graph and profile
state: it does not copy or independently edit tasks. Objectives naming multiple
maps intentionally appear in every matching bucket. Story next steps remain a
separate Wiki-backed projection above it because story progress is manual and is
not exposed by TarkovTracker's public progress API.

Manual story progress is stored in `meta.storyProgress`. Every changed write is
an atomic transaction that snapshots the prior document to
`story_progress_history` and retains 200 versions. Browser storage is only an
optimistic fallback. Curated route definitions may change with reviewed Wiki
evidence, but a data refresh cannot delete the player's recorded stage/decision
document. Ending customization is a non-mutating route preview: it identifies
conflicts with recorded choices instead of rewriting history.

The Tasks workspace remains the canonical task inspection surface. Future
editing uses an overlay model: upstream tasks remain immutable; local tasks and
annotations carry provenance, LL/Essential classification, objectives, maps,
and validated dependency links. This prevents a refresh from destroying user
work and keeps manual additions distinguishable from sourced facts.

Forward work and acceptance criteria live only in [SPEC.md §4](../SPEC.md).

## 7. Risks & mitigations

| Risk | Mitigation |
|---|---|
| **KORD BREACH changes task/trader rules and introduces a separate Seasonal Character** | Active snapshot `1.1.0.0.46624` passed both-mode diffs and invariants. Snapshot promotion is explicit. Seasonal ingestion stays disabled until a safe source exposes stable identity/lifecycle; it is never treated as regular PvP. |
| Story data has no API source | Curated dataset is small (~10 chapters, 4 endings), static per patch; wiki + tsx seed; version it in-repo |
| Logs can't see hideout/level/kills | Design honestly: XP estimator + calibration, manual/OCR capture; never promise what incumbents can't do either |
| TarkovTracker quota/downtime | Cache locally; budget reads; retain the last good projection; surface freshness |
| tarkov.dev burst limits / partial errors | 5-min cache alignment, retries, tolerate `errors`+`data` |
| BSG policy shift on gray-zone tools | Stay in the proven risk class; feature-flag anything in-raid-informative |
| Solo-dev scope creep | Gate work through NORTH-STAR decision filters and SPEC.md §4 |
