# NORTH STAR — Tarkov AI Companion

## The star

> **Reach the player's chosen progression finish line in fewer raids.**

## North-star metric

**Raids-to-goal delta** — solver-projected raids remaining to the player's selected goal versus a transparent baseline.

Supporting metrics:
- **Goal-path integrity** — % of required goal nodes and edges joined to canonical task/objective IDs with source provenance (target: **100%**, with explicit exceptions)
- **Plan Hit Rate** — % of planned, reviewed raids that advance at least one planned objective
- **State freshness** — % of player state updated automatically (no manual entry) within 5 min of a raid ending
- **Between-raid cost** — time spent operating the companion between raids (target: **< 2 minutes**; this is a counter-metric — the companion serves the game, not the reverse)

Raids-to-goal is meaningful only when goal-path integrity is complete. Plan Hit Rate tests whether routes survive contact with actual play; state freshness tests the passive pipeline; between-raid cost prevents the Companion from becoming a chore.

## Decision filters (in priority order)

When choosing what to build or how to build it, the first filter that discriminates wins:

1. **Does it keep the account safe?** Anything outside the proven external-read risk class is flagged, defaulted off, or refused. No feature is worth the main.
2. **Is the relevant progression knowledge trustworthy?** If canonical IDs, edges, goal membership, or provenance are incomplete, repair that before scoring or UI.
3. **Does it close a gap no one serves?** Goal-aware impact, solver, foresight, personalization, and replanning are ours.
4. **Does something existing do it well?** Integrate TarkovTracker, TarkovMonitor, tarkov.dev, its proof-backed overlay, and the Wiki; do not clone their basic surfaces.
5. **Does it reduce raids-to-goal or between-raid cost?** If neither, it is behind work that does.
6. **Does it preserve player agency?** Optimize delegated progression decisions; do not choose the player's character, goal, or obvious preferences.
7. **Does it survive the next patch without a human?** Data-driven, provenance-tagged, snapshot-diffed, and Wiki-cross-validated—or it does not ship.

## Horizons

- **H1 — Daily driver (now):** Kaden's second monitor, every session. Planner + auto-state + copilot. Success = the companion is *missed* when it's off.
- **H2 — The Coach (next):** the companion stops being a passive tracker and becomes a *coach* — deepest **account-safe** capture (logs + end-of-raid results OCR + config/perf telemetry + net-worth), structured into a personal model, driving proactive pre-raid plans, post-raid debriefs, and settings/economy/route/ending feedback. The app wraps agentic loops; occasional *assisted-capture* prompts are acceptable, used only to fill gaps the passive pipeline can't reach. Success = measurably better raids and decisions, not just better plans.
- **H3 — Community surface (real track, no SaaS):** shareable plugin + OBS browser-source overlay + published guide/dataset (story-foresight under CC BY-NC-SA, settings-vs-meta audit). Local-first only — **no hosting, no multi-user auth, no cloud state-of-record.** Promoted from "optional" to a real horizon; ships the novel parts without the SaaS tail. (Squad features / Kord Breach racing remain unforced, behind H1/H2 health.)

## Never list (hard non-goals)

- ❌ Memory reading, process injection, packet interception, input automation, game-file modification — **never**, including "just for testing"
- ❌ Cheating adjacency: no ESP-like intelligence the game didn't willingly write to disk
- ❌ Cloud system-of-record for player state
- ❌ Ungrounded AI answers about game facts
- ❌ RMT, boosting, account-sharing adjacency
- ❌ Rebuilding tarkov.dev, TarkovTracker, RatScanner, or Map Genie

## Current standing decisions

| Decision | Choice | Date |
|---|---|---|
| Product name | **tarkov-ai-companion** | 2026-07-11 |
| Stack | **TypeScript end-to-end** (Node service + React/Vite; pnpm monorepo) | 2026-07-11 |
| Target profile | **Main account** (second, unused account available as testbed) | 2026-07-11 |
| State architecture | **TarkovTracker/TarkovMonitor progression authority; local SQLite planning projection** | 2026-07-30 |
| Data sources | **Layered progression knowledge:** json.tarkov.dev base; `tarkov-data-overlay` proof-backed corrections/story/prestige; EFT Wiki validation and gap evidence; TarkovTracker authoritative player progress; TarkovMonitor sole progress writer | 2026-08-16 |
| Dev method | **Spec-driven** (SPEC.md is the contract; recon precedes build) | 2026-07-11 |
| Product posture | **"The Coach"** — proactive agentic companion, not passive tracker; agentic loops + occasional assisted-capture prompts | 2026-07-16 |
| Player agency | **The conscious player chooses character, progression goal, and personal constraints.** The Companion optimizes sequencing and raid convergence; it does not prescribe “who to play tonight” or other low-value choices. | 2026-08-16 |
| Goal scope | **Kappa, Lightkeeper, selected story ending, specific prestige, level, and custom task sets are first-class finish lines.** Goals must resolve to a canonical, provenance-bearing dependency closure before they can be scored. | 2026-08-16 |
| Task impact | **Goal-conditional marginal raids saved, not a popularity score.** Direct unlocks, valuable downstream closure, gates, newly compatible map batches, branch consequences, and personal effort all contribute; every component is receipted. | 2026-08-16 |
| Community strategy | **Plugin + OBS overlay + guide/dataset (local-first, no SaaS/cloud state)** — H3 promoted to a real track | 2026-07-16 |
| Data-capture depth | **Maximal account-safe:** logs + end-of-raid results OCR + config↔outcome/perf attribution + net-worth/goal ETA | 2026-07-16 |
| Product IA | **Verb-first** (Operate · Understand · Ask · Environment) — lead with *what to do*, not object lists. The deliberate delta vs TarkovTracker's noun-oriented nav (see [research/11](docs/research/11-tarkovtracker-product-recon.md)) | 2026-07-19 |
| State feed | **Authoritative projection FROM TarkovTracker** — sync progress *in* (TarkovMonitor already feeds TT); **no writes back**; local log watcher supplies raid state and supplemental evidence, not competing progression | 2026-07-30 |
| Design language | **TarkovTracker Design System, adapted** (`apps/web/src/design-system/`) — dark-committed tactical console; golden-tan primary on neutral-gunmetal surface ladder, PvP-tan / PvE-blue mode accents, monospace data readouts. Adopting TT's token system (credited) keeps us on the tarkovtracker.org / tarkov.dev bar without rebuilding it, and re-skins only our unique surfaces. | 2026-07-19 |
| Runtime topology | **HERO runs EFT only; Zoe runs TarkovMonitor, Companion, OBS, and Stream Deck.** Both local tools read the mounted `V:` logs; TarkovMonitor writes progression and Companion captures supplemental evidence. | 2026-07-30 |
| Dual-PC performance evidence | **HERO measures locally and pushes pre-aggregated telemetry outbound to ZOE over a dedicated paired mTLS listener.** ZOE never continuously polls HERO through SMB, WMI, PowerShell remoting, remote counters, or desktop control. Configuration and route changes remain manual, and frame, access-path, Tarkov-session, and vendor metrics never collapse into one score. | 2026-09-01 |
| Product surfaces | **Next → Raid Workspace → System**. Raid Workspace owns live operation and post-raid review; the native compact Raid Panel closes that same loop with live pulse capture followed by latest-raid Review. OBS consumes the same state but remains parked. | 2026-08-01 |
| Map utility | **Maps are planner outputs, never preference sliders.** Rank map-valid active work by goal relevance, downstream unlocks, XP/gates, branching, feasibility, and reviewed effort; keep every contribution inspectable. | 2026-08-01 |
| Review evidence | **Ask only for durable facts the game cannot supply:** outcome, optional raid XP/duration correction, map-valid objectives advanced, reusable tags, and notes. Do not turn debrief into a survey. | 2026-08-01 |
| Live raid pulse | **Capture experience at the moment, not via a post-raid survey.** The compact panel may append optional timestamped 1–5 pulse samples during an active raid; samples form a trace, remain local, and attach to the completed raid ledger. | 2026-08-01 |
| Stream Deck boundary | **A local input/status surface, never a new product center.** The first-party plugin may show Companion/Panel/Review, trigger on-demand log Sync, report live raid state, and append explicit 1–5 pulse samples. It consumes the existing Raid Workspace contracts; OBS remains separate and parked. | 2026-08-02 |
| Patch activation | **Stage, inspect, validate, then promote.** A downloaded tarkov.dev snapshot is inert until its default or mode-scoped `data/snapshots/ACTIVE[.<mode>]` pin is explicitly changed after validation. Patch detection never silently changes plans. | 2026-08-21 |
| Seasonal identity | **KORD BREACH Seasonal Character is a separate progression and planning plane.** TarkovTracker exposes it through mode-bound `SZN_` tokens; never alias it to regular PvP. Its validated `pvp-season` world snapshot is independently pinned and active. | 2026-08-21 |
| Seasonal quarantine | **Enforced in code, fail-closed.** Logs expose the seasonal identity (`Session mode: PvpSeason`, distinct profile id — research/13); each known mode ingests only its matching windows. Cross-mode and unknown windows are counted and surfaced, never written into the active profile. Unknown future modes quarantine by default. | 2026-08-21 |
| Current product focus | **V2 knowledge-first rescope:** reconcile the current task/objective/story/prestige/seasonal graph, attach canonical IDs and provenance, and make its audit a promotion gate. Then expand the goal model and replace downstream-count “impact” with goal-conditional marginal route value. Existing capture and Raid Workspace foundations remain inputs, not the product center. | 2026-08-16 |
| Manual progression durability | **Player-entered story and custom progression is local profile authority and must be versioned before mutation.** Upstream refreshes may add or reconcile knowledge, but never clear manual completion or decision state. | 2026-08-21 |
| Raid Preparation task board | **Map expansion is an objective projection, not a second task database.** Every incomplete objective is shown on every canonical map it names, with task/trader/status/source context; mapless work remains outside map buckets. | 2026-08-21 |
