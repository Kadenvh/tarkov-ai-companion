# SPEC — Tarkov AI Companion
### v2.0 · 2026-08-16 · knowledge-first progression speedrun contract

> Governs spec-driven development. [VISION.md](VISION.md) says why; [NORTH-STAR.md](NORTH-STAR.md) says how we decide; this says **what, exactly**. Architecture deep-dive: [docs/DESIGN.md](docs/DESIGN.md). Evidence: [docs/research/](docs/research/) (all claims live-verified 2026-07-11).
>
> **v1.1 (2026-07-16):** "The Coach" reframe; new modules **M9 Connectors** ([SPEC-8](docs/spec/SPEC-8.md)), **M10 Sources** ([SPEC-10](docs/spec/SPEC-10.md)), **M11 Desktop app shell** ([SPEC-9](docs/spec/SPEC-9.md)); new phase **P6 Coach & Distribution**. Toolchain pinned to **pnpm 10.34.5** (11.x deadlocks resolving electron-builder — do not upgrade until fixed upstream).
>
> **v1.2 (2026-08-01):** the raid chapter is consolidated around one **Raid
> Workspace** and the versioned Raid Ledger. Live operation, completed-raid
> review, evidence quality, longitudinal analytics, and coaching now share one
> surface and one data model.
>
> **v1.9 (2026-08-02):** Raid Route replaces the session-bound “Tonight's
> Plan” framing. The Director now ranks each candidate by immediate utility plus
> a discounted one-raid lookahead and emits route, unlock, and level-threshold
> receipts that reconstruct every choice.
>
> **v1.10 (2026-08-02):** route accuracy is now a first-class evidence
> contract. Review coverage, raid-level plan hits, objective conversion,
> progress yield, history, and smoothed map/task bottlenecks share explicit
> denominators and low-sample warnings. Unreviewed captures are gaps, not misses.
>
> **v1.11 (2026-08-03):** KORD BREACH / EFT 1.1 data is staged, diffed,
> validated, and explicitly activated as snapshot `1.1.0.0.46624`. Snapshot
> downloads can no longer silently change the running world model. The new
> Seasonal Character remains a distinct profile identity and must never be
> aliased onto main PvP progression. TarkovTracker's `SZN_` token support is
> accepted for progression reads. A separately validated and pinned Seasonal
> world snapshot now enables planning without changing the Regular/PvE pin.
>
> **v1.12 (2026-08-04):** the seasonal quarantine is now enforced in code, not
> just documentation. Logs expose a stable seasonal identity (`Session mode:
> PvpSeason`, distinct profile id, `gw-pvp-season` gateway — research/13);
> ingestion is windowed by mode transitions and `pvp-season`/`unknown` windows
> are counted, surfaced (`session.quarantined`), and never written into a
> GameMode profile. A pre-fix contamination of `main-regular` was identified
> and a backup-first repair script shipped. `latestSnapshot()` now fails hard
> without an explicit `ACTIVE` pin.
>
> **v1.13 (2026-08-06):** the 1.1 Kappa/Collector rework is confirmed as
> upstream data drift (research/14): live Collector is trader-LL4×7 + Fence
> 3.0 + four quest slots (one OR-group), while tarkov.dev and TarkovTracker
> still serve the legacy 257-flag path. The `?goal=kappa` ETA target now
> derives from the active snapshot. The Kappa goal remodel is backlog #12 —
> deliberately not an overlay, because the OR-group and trader-rep gates are
> inexpressible in the upstream task schema. Ecosystem gates moved: seasonal
> world-data framework merged upstream; TarkovTracker shipped seasonal mode.
>
> **v2.0 (2026-08-16):** the player—not the app—chooses character and finish
> line. V2 is a progression speedrun system for Kappa, Lightkeeper, a selected
> story ending, prestige, level, or custom tasks. Before adding planner polish,
> the world model must reconcile tarkov.dev with the current proof-backed data
> overlay and Wiki evidence, bind story/prestige nodes to canonical IDs, retain
> provenance, and pass an automated knowledge audit. “Impact” becomes
> goal-conditional marginal route value rather than raw descendant count.
>
> **v2.1 (2026-09-01 UTC):** Seasonal is pinned to installed build
> `1.1.0.1.46911` with immutable TarkovTracker overlay 1.80. Ordinary task and
> Storyline planning pass the canonical audit. The separate Wiki task receipt
> is audited-but-conflicted because the public Wiki describes Regular task
> dependencies and Kappa flags; those 324 visible discrepancies do not
> overwrite Seasonal data. Seasonal Prestige remains blocked on three
> regular-fallback task references absent from its graph.
>
> **v1.3 (2026-08-01):** the mission-intelligence loop is closed. Raid-start
> plan snapshots and explicit Reviews now produce Plan Hit Rate, inspectable
> effort evidence, opt-in personal calibration, objective/loadout constraints,
> and ranked raid alternatives.
>
> **v1.4 (2026-08-01):** map preference controls are retired. Map utility now
> follows compatible active objectives and progression value. Review is a sparse
> evidence capture: outcome, XP, duration, relevant objectives, tags, and notes.
>
> **v1.5 (2026-08-01):** task value is inspectable and effort-aware. Every
> planned task exposes completion, XP, downstream-goal, direct-unlock, and
> Kappa/Lightkeeper facts; map ranking sums value per expected raid across the
> compatible active set. Raid replay rejects stale events and repairs legacy
> invalid durations from valid persisted end evidence.
>
> **v1.6 (2026-08-01):** the compact Raid Panel captures optional timestamped
> 1–5 raid pulses. Repeated taps preserve an in-raid trace and attach to the
> completed ledger record without restoring the retired post-raid survey.
>
> **v1.7 (2026-08-01):** the compact Raid Panel now completes the raid loop:
> live pulse capture while deployed, then the same sparse latest-raid Review
> contract used by the full Raid Workspace after the raid ends.
>
> **v1.8 (2026-08-02):** Stream Deck is unparked only as a narrow Companion
> control surface. A first-party plugin opens the app/Panel/latest Review,
> triggers one on-demand Sync, shows live raid/pulse status, and records 1–5
> pulses through a loopback-only desktop bridge. OBS remains parked.

---

## 0. Stack & repo decision record

- **Language:** TypeScript end-to-end (strict mode).
- **Monorepo:** pnpm workspaces.
  ```
  tarkov-ai-companion/
  ├─ packages/
  │  ├─ data-core/      # M1 — ingestion, snapshots, wiki parser, story dataset, ID registry
  │  ├─ state-engine/   # M2 — SQLite store, watchers, estimators, mirrors
  │  ├─ planner/        # M3 — solver, XP sim, foresight, quartermaster
  │  ├─ environment/    # M6 — EFT settings advisor, NVIDIA, PresentMon, ammo tiers
  │  ├─ insights/       # M7 — raid analytics, economy, playstyle fingerprint
  │  ├─ connectors/     # M9 — capability-first local-tool adapters (SPEC-8)
  │  ├─ sources/        # M10 — remote-source monitoring: cache/quota/status (SPEC-10)
  │  └─ shared/         # types, zod schemas, utilities
  ├─ apps/
  │  ├─ service/        # Fastify daemon: watchers host, REST+WS API, agent endpoint
  │  ├─ web/            # React/Vite UI (served by service; second-monitor first)
  │  ├─ agent/          # M4 — Claude copilot service (Agent SDK)
  │  ├─ monitor/        # TarkovMonitor-style live WS consumer (T0)
  │  ├─ desktop/        # M11 — Electron shell: single installable app (SPEC-9)
  │  └─ streamdeck/     # M11 — local Companion controls + live key feedback
  ├─ data/
  │  ├─ snapshots/      # per-patch json.tarkov.dev pulls (committed)
  │  ├─ story/          # curated chapters/endings/decisions (committed, versioned)
  │  └─ overlay/        # manual corrections layered over upstream data
  └─ docs/
  ```
- **Key deps:** **`node:sqlite`** (stable in Node 24 — supersedes better-sqlite3; see [CONTRACTS §2](docs/spec/CONTRACTS.md)), zod, fastify (+ @fastify/websocket), react, vite, vitest, @anthropic-ai/claude-agent-sdk (agent), chokidar (FS events) + polling tails (logs), electron + electron-builder (desktop shell, M11), and the official `@elgato/streamdeck` SDK (local controls, M11.4).
- **Package manager:** pnpm **10.34.5**, pinned via `packageManager` (11.x deadlocks resolving electron-builder — do not upgrade until fixed upstream).
- **Repository:** `C:\tarkov-ai-companion` on Zoe; GitHub repository `Kadenvh/tarkov-ai-companion`.

## 1. Risk-tier policy (governs every feature; see research/03)

| Tier | Definition | Policy | Examples |
|---|---|---|---|
| **T0 — Outside game** | Never touches EFT files/process/screen | Unrestricted | tarkov.dev/wiki ingestion, solver, UI, NVIDIA driver profiles, ETW frame telemetry (PresentMon-class), auto-update |
| **T1 — Passive read of game-written files** | Read-only; files EFT itself writes | Default-on; proven class (TarkovMonitor, 4+ yrs, zero bans) | Log tailing, screenshot-filename position, reading Settings/*.ini, registry install detection |
| **T2 — User-initiated capture** | Screen capture/OCR triggered by explicit user action | Default-on with disclosure; proven class (RatScanner, 5+ yrs) | Hotkey OCR of hideout/stash/level screens; settings-screen capture |
| **T3 — Continuous/automated capture** | Ongoing screen vision without per-event user action | **PARKED indefinitely** (decision 2026-07-11): perf cost on a CPU-bound game + BattlEye optics not worth it. Spawn-frame vision explicitly rejected — spawn-aware features ride the T1 screenshot-position channel instead | Auto spawn recognition via vision model, continuous position estimation |
| **T4 — Forbidden against live servers** | Anything inside the game's process/memory/net/input on the LIVE game | **Never in this product, on any account.** | Memory reads, DLL/process injection, packet interception, input automation, game-file modification, reading BattlEye's own data |

Additional rules: writes to EFT `Settings\*.ini` only while game is **closed**, only values the in-game UI itself exposes, with automatic backup/restore (classified T1-write; player-normal behavior, still disclosed). In-raid-informative features are always tied to the player's own action (their screenshot keybind).

**OCR scope rule (2026-07-11):** T2 capture targets **out-of-raid surfaces only** — stash, hideout, character, trader, settings screens — where the game idles in menus (CPU headroom) and the surface is the RatScanner-proven class. No in-raid capture of any kind beyond the player's own screenshot keybind.

**BattlEye posture (why we won't get flagged):** we are a plain user-mode application that reads files the game writes. We never inject, hook, load DLLs into, read memory of, send input to, draw over, or otherwise interact with the game process or window — so there is no "unknown process interacting with the game" for kernel AC to flag. UI lives in its own window (second monitor). The known BattlEye failure mode for legit tools is soft-block/kick of processes that touch the game window (TarkovRPC precedent) — our architecture never crosses that line, matching the profile of tools with multi-year zero-ban records (TarkovMonitor, TarkovPilot). Performance budget: watcher idle CPU < 1%, no polling faster than 1 s, zero GPU use while the game runs.

### Why injection / memory-reading / anti-cheat-data access stays forbidden (decision, 2026-07-11)

This was raised as a reversal request. It is not reverted, and the reasoning is deliberately recorded here because it is the single most consequential architecture decision in the project.

1. **It is the definition of a bannable offense.** EFT runs BattlEye, a kernel-mode anti-cheat whose entire job is to detect processes that read the game's memory, inject code, or touch its process — because that is exactly what ESP/radar/aimbot cheats do. BattlEye cannot distinguish "benign companion reading memory" from "cheat reading memory"; it detects the *mechanism*, not the intent. Read-only `ReadProcessMemory` against EscapeFromTarkov.exe is detected and banned the same as a full cheat.
2. **It directly contradicts the owner's #1 requirement.** The stated non-negotiable, repeated across every planning session, is "never get my main account banned." Building injection into a product that logs into the main account guarantees the outcome it exists to prevent — typically a permanent account **and hardware (HWID)** ban, non-appealable.
3. **There is no whitelist for it.** BSG operates no partner/approval/registration program that would sanction third-party memory access to the live client. "Get our tool whitelisted so injection is safe" is not an available path — the safe path is to not touch the process at all (see the de-facto-safe tools above).
4. **Reading BattlEye's own data is worse, not a shortcut.** Accessing the anti-cheat's files/memory/telemetry is itself tampering with the anti-cheat — the fastest possible route to a ban, not a "performance optimization."
5. **Against live servers it also harms other players.** Any in-raid information advantage derived from memory in a live PvP raid is cheating against real opponents, independent of the ban question.

**What "maximum access and control" actually means here, and it is a lot:** total control over the *environment and data* around the game — every on-disk config (read/write, game closed), the full log event stream, screenshots, the entire Windows/NVIDIA/telemetry surface, and the tarkov.dev + TarkovTracker + wiki data planes. EFT stores an unusual amount in plain JSON on disk (see [docs/research/06-environment-paths.md](docs/research/06-environment-paths.md)), so the legitimate surface is far larger than for most games. We take all of it. We just never take the one thing that trades the main account for it.

**The only non-bannable context for memory-structure exploration** is fully offline / single-player (SPT-style), against no live server and no real opponents. That is a separate research sandbox, out of scope for this product, and nothing learned there is wired into anything that connects to live servers on any account (main or the spare).

## 2. Module registry

### M1 — Data Core `packages/data-core`
The world model. **Everything downstream keys on tarkov.dev 24-hex IDs.**

| Req | Requirement | Acceptance |
|---|---|---|
| M1.1 | Ingest `json.tarkov.dev` `/{regular,pve}/{tasks,items,maps,hideout,barters,crafts,traders}` into typed, zod-validated models | Full pull < 60 s; validation failures reported, not fatal |
| M1.2 | **Snapshot per patch** into `data/snapshots/<version>/`; diff report between any two snapshots; explicit `data/snapshots/ACTIVE` promotion after both-mode validation | 1.1.0.0.46624 is committed and active; downloading a snapshot only stages it; `diff` names added/removed/changed tasks |
| M1.3 | **Wiki ingestion** via MediaWiki API (`action=parse&prop=wikitext`): parse `Infobox quest` (given by, previous, leads to, reqkappa, location, requirements) + Objectives/Rewards sections (incl. Intel-Center-scaled rewards wiki-only data); polite rate limiting + on-disk cache; CC BY-NC-SA 3.0 attribution (non-commercial) | Parses ≥95% of quest pages without manual fixes; per-page parse fallback logs, never crashes |
| M1.4 | **Cross-validation:** wiki ⟷ tarkov.dev diff (prereqs, kappa flags, trader) → drift report | Known-good on 1.0.6: discrepancy list reviewed & triaged into `data/overlay/` |
| M1.5 | Curated **story dataset** `data/story/*.json`: 10 chapters, stages, 4 endings, decision points w/ consequences, chapter↔trader-task links; seeded from verified wiki research | Schema-validated; every decision has `locks[]`/`unlocks[]` ending effects |
| M1.6 | Graph builder: task DAG w/ gates (level, trader LL, prereq status incl. `failed`, faction, prestige, keys) + failCondition exclusivity sets | Active 1.1 raw regular invariants: **510 tasks, 257 Kappa, 7 Lightkeeper**; reconciled overlay 1.66 graph: **480 active tasks, 231 legacy Kappa flags**, acyclic, known branch triads resolve; counts are versioned, not historical constants |
| M1.7 | Reconciled progression knowledge plane: apply a pinned `tarkov-data-overlay` after base data, preserve per-field provenance, ingest story/prestige/seasonal metadata, and audit joins | Every plannable goal node resolves to canonical task/objective IDs or an explicit reviewed exception; dangling edges/cycles block promotion; `corepack pnpm knowledge:audit` emits the receipt |

### M2 — State Engine `packages/state-engine`
The player model. Local-first, per profile (PvP/PvE × account).

| Req | Requirement | Acceptance |
|---|---|---|
| M2.1 | SQLite store, TarkovTracker-shaped: `{taskId: {complete, failed, timestamp}}`, objective counts, hideout, traders {level, rep}, level + xpOffset, prestige, **progressEpoch** | Round-trips a full TarkovTracker `GET /progress` import losslessly |
| M2.2 | **Log watcher** (T1): session-folder discovery (registry → `<install>\Logs`), polling tail w/ `FileShare.ReadWrite` semantics + byte-offset resume; parse quest events (types 10/11/12), raid lifecycle (`UserMatchCreated`/`UserConfirmed`/`GameStarting`/`GameStarted`/`UserMatchOver`), map, mode, profile, flea sales, group events | Replays my real 2026-05-25 session logs correctly (Factory raid detected end-to-end); quest transition applied < 5 s from log write |
| M2.3 | **Historical backfill**: scan all log folders with (profileId, version) breakpoints | Reconstructs task state from available history in one command |
| M2.4 | **Screenshot watcher** (T1): position+quaternion from filename; folder-creation re-arm (folder doesn't exist yet on this machine) | Emits position events paired with current map |
| M2.5 | **XP estimator**: task XP (data) + raid-outcome heuristics + manual calibration points; confidence interval surfaced | Level estimate within ±1 level after calibration in test scenarios |
| M2.6 | Manual + OCR-assisted capture (T2) for log-invisible state: hideout levels, trader rep, exact level | Hideout state updatable in < 60 s of user effort |
| M2.7 | **TarkovTracker projection:** scheduled/on-demand reads, quota guards, reconciliation receipts; TarkovMonitor remains the only progress writer | Progress stays locally usable during API outages; no duplicate writes |
| M2.8 | Raid journal: every raid (map, mode, duration, queue, outcome inference) persisted → feeds M7 insights; stale pre-start events cannot close a restored raid and invalid legacy durations are repaired or cleared | Journal row per raid in replay tests; no negative duration reaches analytics |

### M3 — Planner `packages/planner`
The moat. Deterministic, testable, explainable.

| Req | Requirement | Acceptance |
|---|---|---|
| M3.1 | Goal model: any subset of {Kappa, selected story ending, Lightkeeper, prestige N, level N, custom task sets} | Each goal compiles to a canonical dependency closure with branch policy and provenance; goals compose without conflict; infeasible or under-sourced goals are explained, never guessed |
| M3.2 | **Raid Director**: rolling horizon over the player-selected character and goals; batch compatible active work by goal-conditional marginal raids saved. Receipts separate immediate completion/XP, direct and valuable downstream unlocks, gate relief, branch effects, newly created same-map opportunities, and review-grounded effort | A task may outrank a locally better task when it unlocks a higher-value future batch (including another map); every component and source is reconstructable; raw descendant count alone cannot decide rank; **replan < 2 s** |
| M3.3 | **XP/level simulator** along the plan; gate-stall detection (Collector@45, flea 25/30/35/40, trader LLs) | Correctly predicts stall in a constructed stall fixture |
| M3.4 | **Foresight Guard**: warnings from failConditions exclusivity + story decision graph; blocking confirmations on irreversible choices | Every mutually-exclusive branch + every story decision emits a warning with consequence text |
| M3.5 | **Quartermaster**: per-item cheapest acquisition (flea @ level-gate vs trader vs barter vs craft) with task-unlock awareness; craft-timer schedule; FIR-needs routed to planned raids w/ coordinates | Shopping list for next-N-raids with total cost; craft starts scheduled against plan timeline |
| M3.6 | Explainability: every recommendation carries machine-readable reasons | UI/agent can render "why" for any line item |

### M4 — AI Copilot `apps/agent`
Claude over ground truth. Grounded, never guessing.

| Req | Requirement | Acceptance |
|---|---|---|
| M4.1 | Tool-armed agent (Agent SDK): tools = state queries, solver calls, data lookups, wiki citations | Agent answers cite state/data; zero unsourced game facts in eval set |
| M4.2 | NL goal intake → M3.1 goal model ("Kappa + Savior before prestige") | Round-trips to the correct goals and story guards without changing planner utility |
| M4.3 | **Per-raid briefing**: map, batch order, keys/items to bring, decision warnings | Briefing < 200 words, generated < 10 s, factually consistent with plan |
| M4.4 | **Event-driven replan**: raid-end log event → replan → notify (UI toast; optional n8n → Discord/phone) | Fires end-to-end on replayed logs |
| M4.5 | **Observed calibration proposals**: bounded, inspectable task/XP emphasis suggestions from sufficient reviewed evidence; never change map compatibility or auto-apply | Sparse evidence yields no change; every proposal has a rationale and requires confirmation |

### M5 — Surfaces `apps/web` + `apps/service`
| Req | Requirement | Acceptance |
|---|---|---|
| M5.1 | Service daemon: hosts watchers, REST+WS API, serves web | Survives sleep/wake + game restarts; auto-starts option |
| M5.2 | **Raid Route** view (route receipt + raid cards: batch, prep, warnings) | Primary screen usable at second-monitor glance distance |
| M5.3 | Goals dashboard plus a dedicated **Storyline** workspace: 10 Wiki-backed chapter cards, canonical objective/branch tracking, chapter-level completion controls, versioned manual profile persistence, ending foresight, a non-mutating target-ending route preview, and per-step Raid Preparation briefings | Story progress survives restarts and retains 200 pre-mutation versions; target routes distinguish recorded facts from hypothetical planning; unlocked next steps expose Wiki context and canonical IDs before queueing |
| M5.4 | Raid Preparation: Quartermaster buy/barter/craft/FIR planning plus an expandable canonical map task board | One screen shows shopping needs, every incomplete mapped objective from an EFT-log-confirmed active task, and each unlocked chapter's current required map-backed Storyline step; merely incomplete/available trader tasks stay hidden; multi-map work appears in every applicable bucket with source grouping and Wiki provenance |
| M5.5 | Map view: live position (screenshot events) on tarkov.dev-style map; **spawn-aware route overlay** for the selected batch (v1: waypoint straight-line/hand-authored graphs; navmesh = open question) | Position marker < 2 s after screenshot; route renders for batch objectives |
| M5.6 | Between-raid cost instrumented (NSM counter-metric) | Time-in-app metric visible to us |
| M5.7 | **Raid Workspace:** live operations during a raid; latest-completed review, Ledger, analytics, and adaptation between raids | One destination opens automatically on raid start/end; compact panel captures live pulses and edits the same latest-raid Review record as the full workspace ✅ |
| M5.8 | **Tasks workspace + progression graphs:** one ordinary-task dataset exposed through List, Traders, Maps, and Graph lenses, plus a Story/Endings route graph | All task lenses share canonical status, goal relevance, Wiki evidence, and direct-unlock impact. Graph is an interactive top-to-bottom canvas with pan/zoom, minimap, fit controls, and complete-chain isolation; story edges render only canonical requirements and ending assignments. TarkovTracker remains the manual correction/write owner. ✅ |

### M6 — Environment & Meta (expanded scope)
| Req | Requirement | Tier | Acceptance |
|---|---|---|---|
| M6.1 | Settings advisor: read current `Settings\*.ini` + in-log settings dump; recommend vs curated meta profiles (sourced/updated from community metas); one-click apply **game-closed** w/ backup | T1/T1-write | Apply→launch→verify loop leaves game identical to hand-set |
| M6.2 | NVIDIA optimization: per-game driver profile (DRS) recommendations + apply; Reflex/DLSS guidance | T0 | Profile applied & verified via nvidia-smi/NVAPI query |
| M6.3 | **Performance monitor**: frame telemetry (PresentMon-class ETW), per map/settings/patch; regression alerts | T0 | FPS percentiles per raid stored in journal; patch regression flagged |
| M6.4 | Trending-meta feeds: ammo tiers, loadout metas (tarkov.dev data + curated sources) surfaced in briefings | T0 | Ammo recommendations match current-patch data |
| M6.5 | **Dual-PC telemetry experiment:** strict QPC/UTC records, global WAL store, outbound-only HERO batches, paired mTLS ingest, clock exchange, quality flags, and separate frame/network/Tarkov/ZOE lanes. System changes and route conditions remain manual. | T0 | Duplicate batches are idempotent; conflicting sequences fail closed; unavailable counters persist as `NULL`; no HERO listener or remote polling exists |

### M7 — Personal Insights
| Req | Requirement | Acceptance |
|---|---|---|
| M7.1 | Raid analytics: survival by map/time-of-day/duration; queue-time patterns; session rhythm | Dashboards over ≥30 journaled raids ✅ |
| M7.2 | Economy tracking: flea sales (logs) + snapshot-based net-worth estimates | Weekly net-worth curve ✅ |
| M7.3 | Playstyle fingerprint feeding M4.5 weights | Documented feature vector, inspectable ✅ |
| M7.4 | Net-worth trajectory + **goal-ETA** (`GET /api/insights/networth?goal=`) | ✅ built |
| M7.5 | Per-raid **highlight index** (`GET /api/insights/highlights`) | ✅ built |
| M7.6 | **Config↔outcome attribution** — settings-hash change vs survival/FPS, joined on connector-reading provenance (`GET /api/insights/attribution`) | ✅ built |
| M7.7 | **Raid Ledger + Review:** versioned joined observations, honest capture coverage, atomic outcome/annotation capture, expected-vs-actual plan evidence, filters, and portable exports | ✅ built and live against the main profile |
| M7.8 | **Route accuracy:** review coverage, plan-hit and objective-conversion denominators, progress yield, recent history, and smoothed recurring map/task bottlenecks | ✅ built; low-N evidence is labeled and never treated as planner proof |

### M8 — Platform
| Req | Requirement | Acceptance |
|---|---|---|
| M8.1 | **Auto-update**: app self-update channel + data refresh cadence (prices 5-min-aligned; static on patch detect via version-in-log-path change) | New EFT version detected from log folder name → snapshot+diff prompted automatically |
| M8.2 | Patch-drift sentinel: on new patch, stage data, diff both modes, run invariants, then explicitly promote | ✅ KORD BREACH 1.1 migration produced a reviewable diff and activated only after full typecheck/test/build validation |
| M8.3 | Config, secrets (tokens), profiles (main + second account slot), logging | Fresh-machine setup < 10 min |

### M9 — Connectors `packages/connectors` (SPEC-8)
Capability-first pluggable adapters for the user's *local* tools; T0/T1 only (registration refuses > T1). The plugin seam for H3.
| Req | Requirement | Acceptance |
|---|---|---|
| M9.1 | Registry + capability resolver + provenance envelope | ✅ built |
| M9.2 | First-party connectors: `eft-config` (game-config); TarkovTracker read now via M10 Sources | ✅ eft-config built |
| M9.3 | Vendor adapters: Wootility (keyboard-actuation), SteelSeries Sonar (audio-mix), NVIDIA (gpu-3d-profile/perf-telemetry) | ✅ Wootility + NVIDIA + Sonar reads built |
| M9.4 | Assisted-capture fallback (manual-capture) | ✅ built |
| M9.5 | Orchestration writes — opt-in, reversible, backup-first (unblocks M6.2 DRS write) | 🚧 `game-config` write shipped (opt-in, backup-first, game-closed; gated off in the service — no write route live yet); DRS/audio writes open |
| M9.6 | Plugin seam: out-of-tree connector loader (H3) | ⏳ open |

### M10 — Sources `packages/sources` (SPEC-10)
Efficient monitoring of *remote* data sources; sibling to M9. Cache + quota ledger + retry + status. **TarkovTracker read-pivot** (TM→TT is the live state source; we read, not write).
| Req | Requirement | Acceptance |
|---|---|---|
| M10.1 | Registry + TTL/ETag cache + quota ledger + retry/backoff | ✅ built |
| M10.2 | First sources: tarkov-dev JSON (game-data/prices), TarkovTracker read (progress-read, GP) | ✅ built |
| M10.3 | Status surface: `/api/sources/status` + `source.status` WS + UI view | ✅ built |
| M10.4 | EFT wiki (MediaWiki, story) + tarkov.dev manager submit (opt-in, off) | ✅ built (submit registered but disabled; no submit route exposed) |

### M11 — Desktop App Shell `apps/desktop` (SPEC-9)
Single installable Windows app (Electron): main spawns service+agent sidecars on bundled Node 24+, renderer = the service's web UI.
| Req | Requirement | Acceptance |
|---|---|---|
| M11.1 | Shell + sidecar lifecycle (health-gate, tray, single-instance, clean shutdown) | ✅ built (34 tests; bundled service boots to /api/health) |
| M11.2 | Installer: `corepack pnpm --filter @tac/desktop dist` → NSIS `.exe` | ✅ built (MSI deferred; signing remains a distribution concern) |
| M11.3 | Auto-update channel (electron-updater; ties to M8.1) | ⏳ deferred |
| M11.4 | Stream Deck control surface: loopback desktop bridge + first-party plugin for windows, Sync, live status, and pulse capture | ✅ built and locally linked (2026-08-02) |

## 3. Phase mapping (build order)

| Phase | Modules | Exit criterion | Status |
|---|---|---|---|
| **P0 Foundation** | M1 complete; M8.2 skeleton | Versioned invariants green; story dataset v1; wiki pipeline parsing | ✅ 2026-07-11; revalidated on 1.1.0.0.46624 on 2026-08-03 |
| **P1 Planner MVP** | M3.1–M3.4; M5.1–M5.3 (seed state via M2.1 import/quiz) | **Raid Route drives a real session** | ✅ live on Zoe; objective-aware effort and preparation validated 2026-07-30 |
| **P2 Auto-state** | M2.2–M2.8; M3.5; M5.4 | State freshness ≥ 90% automatic | ✅ 2026-07-11 (58 real sessions backfilled: 118 raids / 115 quest events / 119 flea sales) |
| **P3 Copilot** | M4.1–M4.4 | Raid-end → replan → briefing loop live | ✅ 2026-07-11 (live grounded briefing verified over agent-sdk) |
| **P4 Environment** | M6, M7, M4.5, M5.5 | Settings/NVIDIA/perf + insights daily-driver | ✅ 2026-07-11 (M6.2 DRS *writes* deferred, recorded in SPEC-4) |
| **P5 Edge** | squad, seasonal identity/source support, map route overlay, wiki⟷API drift automation (M1.4) | Feature-flagged, individually approved; seasonal cannot ship without an independently observable profile | ⏳ open (`diff` + explicit activation shipped) |
| **P6 Coach & Distribution** | M9 connectors, M10 sources, M11 desktop shell/installer, "The Coach" data streams, UI elevation | Single installable app + efficient source layer + proactive coaching | 🚧 largely shipped (2026-07-16): M10 sources complete; M9 connectors + `game-config` writes, verb-first "Coach" IA, and the M11 NSIS desktop app built. Remaining: M9.5 DRS/audio writes, M9.6 plugin loader, M11.3 auto-update |

## 4. Forward backlog

V2 is ordered by epistemic dependency: trustworthy progression knowledge,
then goal compilation, then impact/route optimization, then presentation.
The versioned Raid Ledger remains the personal-effort evidence source, but it
cannot compensate for an incomplete world graph.

### V2 — progression speedrun core

1. ✅ **Reconciled knowledge plane (first slice, 2026-08-16):** pin and ingest the current
   `tarkov-data-overlay` over the active tarkov.dev snapshot, including shared
   and mode-specific task patches, disabled/additional tasks, story objectives,
   prestige requirements, and seasonal metadata. Preserve source/version and
   field-level provenance; never silently mutate the active snapshot. Overlay
   1.66 is pinned to commit `29eaf502`; regular/PvE task projections, canonical
   story, prestige, and 39 seasonal perks are loaded and audited. Regular task,
   ending, and prestige goal compilation are structurally ready. PvE reports four
   unresolved prestige-task references from its regular-data fallback.
   **Cross-plane correction (2026-08-16):** the overlay's 119 story-quest IDs
   are a canonical namespace distinct from ordinary trader tasks, not failed
   identity joins. The two explicit chapter→task unlocks are now typed and
   audited as one OR gate: completing either Batya or The Ticket unlocks
   Network Provider - Part 1. Both target references resolve in regular and
   PvE; no name-based or guessed story↔task equivalence is permitted.
2. 🚧 **Wiki evidence loop:** use MediaWiki as structured validation and gap
   evidence, with cached polite reads, attribution, parser coverage, and a
   reviewable base↔overlay↔Wiki drift report. Scraping is a fallback for facts
   the API cannot expose, not an unversioned runtime dependency.
   **Live gate (2026-08-17):** `corepack pnpm wiki:story-audit` records MediaWiki
   revision IDs and performs one-to-one canonical↔Wiki matching for all ten
   chapters. The Ticket is reconstructed from revision 346748 at 145/145
    objectives with exact optionality and explicit route conditions. All ten
    chapters pass; unmatched rows at differing source grains remain visible in
    separate canonical-coverage and Wiki-coverage receipts. Three reviewed Wiki
    corrections apply to Tour, Falling Skies, and Boreas.
    **Seasonal task gate (2026-08-21):** the live `pvp-season` audit checked
    448 Wiki pages for 461 canonical tasks and matched 1,192/1,356 objectives
    (87.9%). It remains blocked by 330 task discrepancies, dominated by missing
    Kappa flags and prerequisite/unlock edges in the current upstream payload.
    Triage shared-field loss against the trusted snapshot before treating true
    Seasonal additions/removals as mode-specific drift; do not mark this audit
    ready or silently borrow the Regular graph.
3. 🚧 **Goal-complete model:** implement selected ending and prestige targets,
   consume the canonical story-quest plane and the explicit cross-plane unlock
   bridge, and represent branch/OR gates.
   Kappa and Lightkeeper use the same goal compiler rather than special UI
   labels. Unsupported seasonal planning remains parked, not aliased.
   **Compiler foundation (2026-08-16):** `compileProgressionGoals()` now emits
   separate task IDs, canonical story targets, evidence-backed story OR gates,
   and sequential prestige stages. It blocks unknown endings, out-of-range
   prestige levels, missing prestige tasks, and Wiki-unverified story targets.
   Canonical player story-state evaluation is now connected to `/api/story`;
   mutually exclusive stages are counted as one OR unit, conjunctive route
   conditions select only the player's branch, and invalid IDs are rejected
   before persistence.
   **Runtime slice (2026-08-17):** `/api/goals` and the V2 Goals surface now
   accept selected endings and prestige levels, compile every proposed goal
   before persistence, and reject blocked knowledge with a 409 receipt. The
   receipt separates task closure, required story progress, unresolved branch
   targets, cross-plane OR gates, and sequential prestige stages; `/api/plan`
   uses the compiled task closure and carries the same receipt. Ending-only
   story objectives are shown as canonical critical-path requirements, not
   invented raid recommendations. Remaining: schedule applicable story
   objectives only after their map/constraint semantics are strong enough for
   the Raid Director.
4. **Impact V2:** compute goal-conditional marginal route value from direct
   unlocks, weighted downstream closure, gate relief, branch consequences,
   and the map batches an unlock creates. Combine with observed personal effort
   only after structural value is correct. Ship fixtures for cross-map unlock
   cases such as a Customs completion opening valuable Shoreline work.
5. 🚧 **Speedrun surface:** show chosen goal, dependency critical path, best
   currently executable batches, alternative cost, and receipts. Remove
   “tonight,” character-selection advice, and low-agency recommendation copy.
   The Goals surface accepts player-selected ending/prestige inputs and shows a
   compiler-backed task/story critical-path receipt. The Tasks workspace adds
   List, Traders, Maps, and Graph lenses over the same complete reconciled
   ordinary-task DAG, with goal/actionable/remaining scopes, impact/level/name
   sorting, trader/map/status/impact filters, expandable prerequisites/
   objectives/unlocks/branch effects, and direct EFT Wiki evidence links. The
   Graph lens adds pan/zoom/minimap controls and full ancestor-and-descendant
   chain isolation. The Story tracker adds a route graph of
   canonical chapter requirements and ending assignments without inventing a
   linear order where the source does not define one. Executable batch and
   alternative-cost presentation remains in the Raid Route refinement.

   EFT logs provide explicit task-started, task-finished, and task-failed
   events. They do not provide a task-available event: availability and lockout
   are derived from the canonical graph plus known player state. Story stages
   with ordinary source-task bindings can eventually consume those events, but
   chapter-native objective completion remains a separate capture/manual-state
   problem and is not inferred from silence.
   Trader requirements participate in the Tasks status receipt: known unmet
   gates are blocked, missing trader state is unverified, and “available” is
   presented as requirements-met rather than proof EFT offered the task.

6. 🚧 **Editable task model:** keep upstream ordinary tasks immutable and layer
   profile-scoped annotations/custom work over canonical IDs. Required fields:
   stable local ID, title, trader, LL band (`LL1`–`LL4` or `Essential`), objective
   text/type/count, zero-or-more canonical maps, prerequisite/unlock/failure links,
   Wiki/source URL, notes, and provenance (`tarkov.dev`, overlay, Wiki, or manual).
   Editing an upstream task creates an override/annotation; it never rewrites the
   pinned snapshot. Custom objectives must flow through the same Tasks lenses and
   Raid Preparation map projection. Remaining work: persistence/API/editor UI,
   link validation/cycle checks, export/import, and conflict presentation when a
   later overlay disagrees with a manual override.

**Raid chapter closeout (2026-08-01):** the full-app live and post-raid views
are consolidated; review persistence, history, quality metrics, plan snapshots,
and exports are complete. Remaining items below are new intelligence/capture
domains, not unfinished Raid Workspace UI.

The next development slice must deepen the between-raid decision loop. The
narrow Stream Deck input/status surface is complete because it consumes proven
Raid Workspace state; OBS and broad connector expansion remain parked.

### Completed — mission execution (2026-08-01)

1. ✅ **Objective feasibility model:** target counts, map, survival, distance,
   time, weapon/equipment constraints, and review-confirmed personal history
   produce an inspectable per-objective estimate. Calibration requires three
   matching reviewed attempts and is off until the player enables it.
2. ✅ **Loadout compatibility contract:** weapon/mod, compatible-ammo, worn
   equipment, and forbidden-equipment requirements are surfaced before queue.
   Ownership remains intentionally separate until inventory capture exists;
   this project does not become Rat Scanner.
3. ✅ **Plan outcomes:** Review records which raid-start planned objectives
   advanced and preserves expected-versus-actual evidence in the Raid Ledger.
   Plan Hit Rate and opt-in observed-effort calibration consume this evidence;
   the underlying attempts remain inspectable. Review captures only outcome,
   optional XP/duration, map-valid objectives, reusable tags, and notes.
4. ✅ **Alternatives and confidence:** every selected raid can expose the next
   two map/batch candidates, utility delta, estimated effort, expected raids
   saved, constraint-driven confidence, sample count, and evidence freshness.

### Next — personal coaching

5. ✅ **Observed effort calibration:** Plan Hit Rate and per-objective/map
   attempts come only from reviewed planned raids. Unreviewed raids are never
   failures; applying personal pace is explicit and reversible.
6. ✅ **Economy-aware preparation:** profile-scoped manual ownership (total +
   FIR subset), budget, required-equipment replacement exposure, readiness,
   and feasible craft visibility now turn the raw acquisition list into an
   actionable shortage plan. No live-stash claim or Rat Scanner duplication.
7. ✅ **Grounded briefing and debrief:** the agent assembles typed evidence
   packets before narration. Briefings bind the selected plan, preparation,
   economy, foresight, and progression receipt; debriefs bind the Raid Ledger,
   captured plan, explicit Review, current progression receipt, and next
   prepared action. The packet and source tags remain visible, and deterministic
   prose is returned when the model is unavailable.
8. ✅ **Progression-derived map utility:** preference sliders and map-cost
   overrides are removed. Any-location objectives can fill a candidate raid;
   map-bound objectives appear only on compatible maps, including historical
   Reviews after EFT log aliases are resolved to tarkov.dev map IDs.
9. ✅ **Route evidence scorecard:** the Raid Workspace measures review
   coverage, raid plan hits, expected-objective conversion, and advances per
   reviewed raid. Recent reviewed raids remain inspectable; repeated map/task
   misses use Laplace-smoothed rates and low-sample warnings. Captured but
   unreviewed raids and plans without actionable objectives are excluded from
   performance denominators.
10. ✅ **Patch resilience foundation:** snapshot downloads stage immutable data;
    regular/PvE diffs and invariant checks precede explicit activation through
    `data/snapshots/ACTIVE`. KORD BREACH 1.1 passed the full repository gate.
11. ✅ **Season-profile source contract** *(completed 2026-08-21, research/13)*:
    the identity half is answered — logs expose `Session mode: PvpSeason`, a
    distinct seasonal profile id, and a dedicated season gateway; the
    quarantine (SessionMode plane, windowed ingestion, receipts) is built and
    tested. `pvp-season` is now a first-class `GameMode`: a validated current
    snapshot is selected through `ACTIVE.pvp-season`, its `main-pvp-season`
    profile ingests only PvpSeason windows, and planner/Tasks/Raid Preparation
    consume that isolated world. TarkovTracker's mode-bound `SZN_` token is
    selected independently for read-only reconciliation. Unknown future modes
    and cross-plane windows still fail closed; Seasonal is never aliased to
    Regular and the Companion remains read-only toward TarkovTracker.

12. **Kappa goal remodel (1.1 Collector rework — research/14):** ✅ shipped
    2026-08-06. The `kappa` goal resolves to the four quest-slot anchors
    (OR-group follows the player's own branch; non-chosen branches pruned
    from completion goals while their prereq chains stay) + prerequisite
    closure, with legacy-flag fallback on pre-rework graphs. Trader
    progression is simulated: tasks carry `finishRewards.traderStanding`,
    `SimState.traderRep` accrues along the plan, rep-yielding tasks outside
    the goal set are pulled in (weighted, receipted `components.loyalty` /
    `requiredFor: "loyalty"`) while LL4×7 targets lag, and
    `Plan.loyaltyProgress` reports per-trader rep/thresholds/projected raid
    plus Fence karma as a tracked non-plannable constraint. The wiki-sourced
    spec lives in `data-core/src/kappa.ts` behind a snapshot drift-tripwire
    test. Remaining: (a) Collector itself re-enters the goal set as apex
    target once upstream fixes its stale 70-prereq structure (watch
    tarkov-data-manager #849/#852 and tarkov-data-overlay `$meta.version >
    1.55`); (b) the retired "Kappa Path" 257-flag display copy in Goals.

### Later — separately gated domains

12. Map pathing requires a public/community waypoint source or a small
   hand-authored graph; no process memory, packet capture, or game automation.
13. ✅ Stream Deck consumes already-proven app state through M11.4 and does not
    drive core product design. OBS remains parked.
14. NVIDIA/audio writes, plugins, auto-update, and alternate notifications each
    require their own risk/maintenance case before implementation.

Resolved/parked: spawn vision remains parked; the built-in desktop notification
path replaces an n8n dependency; a second account is only a fixture/test source
under the same absolute safety rules. Collector/Kappa counts are snapshot
invariants and must be reported by version rather than forced to historical
numbers.

## 5. Definition of done (per feature)

Typed + zod-validated boundaries · vitest coverage on logic (solver/parsers ≥ 80%) · risk tier declared in code (`@tier` annotation) · explainability payload present (M3/M4 features) · works against replayed real logs where applicable · documented in module README.
