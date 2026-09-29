# CONTRACTS — cross-package interface contract
### v2.0 · 2026-08-16 · binding cross-package contract

> Every package/app builder follows this document exactly. Where a SPEC-n doc and this file disagree, **this file wins** (update both if a change is negotiated). Conventions inherited from existing packages: ESM (`"type": "module"`), strict TS extending [tsconfig.base.json](../../tsconfig.base.json), `exports: { ".": "./src/index.ts" }` (no build step — tsx/vitest consume TS directly), zod at boundaries, vitest tests in `test/`, fixtures in `test/fixtures/`, risk tiers declared as `@tier T0..T4` JSDoc on modules that touch the environment.

## 1. Package map & ownership

| Package | npm name | Owns | Depends on |
|---|---|---|---|
| `packages/shared` | `@tac/shared` | TarkovId, GameMode, shared zod utils | — |
| `packages/data-core` | `@tac/data-core` | snapshots, task graph, wiki, story, **market loaders (items/barters/crafts/traders — added by quartermaster builder)** | shared |
| `packages/planner` | `@tac/planner` | solver, availability, levels, foresight, **quartermaster.ts (M3.5)** | shared, data-core |
| `packages/state-engine` | `@tac/state-engine` | SQLite store, log watcher/parser, backfill, screenshot watcher, XP estimator, TarkovTracker import, raid journal, patch detection | shared, data-core |
| `packages/environment` | `@tac/environment` | EFT settings advisor, NVIDIA advisor, PresentMon ingest, ammo/meta tiers | shared, data-core |
| `packages/insights` | `@tac/insights` | raid analytics, economy tracking, playstyle fingerprint | shared (reads DB via SQL contract §4) |
| `packages/connectors` | `@tac/connectors` | M9 capability-first adapter layer (EFT config, Wootility, manual-capture; registry + provenance envelope). **T0/T1 only — registration refuses > T1.** | shared, environment |
| `packages/sources` | `@tac/sources` | M10 remote-source monitoring layer: registry + disciplined client (cache-first TTL, conditional 304s, quota budgeting, retry/backoff); tarkov.dev JSON (game-data/prices) + TarkovTracker (progress-read). **Read-only, network-only — no game contact, no writes.** | shared |
| `apps/service` | `@tac/service` | Fastify daemon: REST+WS (§5), watcher host, serves web build, patch sentinel | all packages |
| `apps/web` | `@tac/web` | React/Vite UI (§6) | service API only (HTTP) |
| `apps/agent` | `@tac/agent` | Claude copilot: tools over service API, briefings, replan pipeline, learned weights | service API only (HTTP/WS) |
| `apps/desktop` | `@tac/desktop` | Electron lifecycle, windows, sidecars, loopback Stream Deck bridge (§5.8) | service + agent sidecars |
| `apps/streamdeck` | `@tac/streamdeck` | First-party Elgato actions and live raid-state feedback | desktop bridge only (HTTP loopback) |

### 1.1 Snapshot activation

`data/snapshots/<version>/` is immutable staged world data. The single-line
`data/snapshots/ACTIVE` file selects the snapshot consumed by default;
`ACTIVE.<mode>` may independently select a validated mode-specific snapshot. The
snapshot download command must not change that pointer. `snapshot:activate`
must validate both `regular` and `pve` task graphs before replacing the pointer;
the pinned overlay manifest must also list the candidate snapshot as compatible.
An invalid, unrecognized, or missing snapshot remains inactive. Callers may use an explicit
snapshot reference for diffs and tests without changing runtime.

`GameMode` is `regular | pve | pvp-season` — the world-data planes with
snapshots and profile stores. `SessionMode` adds `unknown` as the
log-observed identity plane: `Session mode: PvpSeason` (EFT 1.1) normalizes to
`pvp-season` (matching json.tarkov.dev's seasonal gameMode identifier) and any
unrecognized mode string normalizes to `unknown` — never to `regular`.
Ingestion is windowed by `Session mode:` transitions. Events are applied only
when their known mode matches the selected profile plane. Cross-mode and
`unknown` windows are quarantined, counted (`PumpSummary.quarantined`,
`BackfillResult.eventsQuarantined`), and surfaced via `session.quarantined`.
A quarantined window also never sets the store's `profileId`.

Profiles are plane-scoped (SPEC #11 first slice): each profile ingests ONLY
its own plane's windows (`ProfileStore.sessionPlane`, from the key suffix —
`main-regular`, `main-pve`, `main-pvp-season`) and quarantines everything
else, in both directions. `pvp-season` is a full planning plane backed by its
own validated snapshot pin and mode-bound `SZN_` TarkovTracker projection.
Only an unrecognized future plane reports `planning: "parked"`.

**Progression regressions are quarantined, never mirrored.** Progression is
monotonic in normal play, so an upstream read that reports *less* progress than
local state (a completed task uncompleted, a failed task un-failed, an objective
counter moving down) is either a deliberate manual correction upstream or
upstream corruption. `syncTarkovTracker` therefore holds such a read
(`reason: "regression-quarantined"`, receipt persisted to
`meta.pendingProgressRegression`, surfaced via `progressionStatus().pendingRegression`
and a `notice` broadcast) and applies nothing. The player decides explicitly:
`POST /api/state/progression/regression/{apply,reject}`. Every applying sync
that changes something first writes a restorable snapshot of the local
projection to `progress_snapshot` — contaminated completions are
indistinguishable from real ones after the fact, so a "before" state is the only
recourse. This exists because on 2026-08-06 TarkovMonitor 2.0.x (no seasonal
gating on its TarkovTracker writes, no game mode transmitted) wrote KORD
seasonal task states onto the account's PvP row via a PvP token bound to the
seasonal profile id, silently uncompleting real main-profile tasks; seasonal
reuses identical task ids, so only the direction of travel is detectable.

**Progression import is plane-scoped, enforced at every entry point.**
TarkovTracker API tokens are per-mode (`PVP_` / `PVE_` / `SZN_`). Config keeps
one token per plane so switching profiles cannot overwrite another mode's
credential. Importing a projection onto the wrong plane is refused by the
mode-prefix check before persistence and sync, both
`/api/state/{sync,import}/tarkovtracker` routes (409 on mismatch), and the
scheduled read feed's active-plane token selection. `ProfileStore` still fails
closed for an `unknown` session plane. Seasonal planning uses only its staged,
validated, mode-scoped snapshot—never the regular world. Progression reads and
planning availability are independent.

### 1.2 Progression knowledge contract

The planner consumes a reconciled, versioned knowledge projection—not raw
tarkov.dev rows and not Wiki prose. Merge order is deterministic:

1. active tarkov.dev snapshot;
2. pinned shared `tarkov-data-overlay` task corrections/additions;
3. matching mode-specific overlay;
4. locale strings;
5. reviewed local exceptions only when accompanied by evidence and expiry.

Entities join only inside their declared canonical namespace. Cross-plane
relationships require an explicit source edge; matching names are never an
identity rule. Every overridden planning field retains `{ source, version,
retrievedAt, evidence? }` provenance. Disabled tasks cannot enter goal closure.
Missing references, dependency cycles, or unbound plannable story objectives
are promotion blockers. `auditProgressionKnowledge()` and
`corepack pnpm knowledge:audit` are the machine-readable gate; map-null rows are
reported as coverage, not automatically treated as defects because many tasks
are legitimately location-agnostic.

Wiki ingestion supplies validation, evidence, and gap filling through cached
MediaWiki reads. It never silently overwrites the canonical projection at
runtime. Any fact with unresolved source disagreement carries uncertainty and
cannot be used as an invisible scoring advantage.

`data/overlay/wiki-story-evidence.json` is the revision-pinned story validation
receipt. `corepack pnpm wiki:story-audit` refreshes the comparison report but
does not mutate this reviewed evidence automatically. A chapter marked
`verified:false` evaluates to `blocked`; any ending or prestige goal depending
on it carries a compiler blocker. Task-goal readiness is reported separately
from ending and prestige readiness.

The Ticket revision-pinned source is expanded into 145 canonical objectives.
Stages may carry `conditions[]`; every condition must match the player's
decision state for that route stage to apply. `endingIds[]` identifies every
ending route that requires a stage, including shared pre-branch and Terminal
objectives. Optional acquisition helpers never become required ending targets.

Story is a separate canonical progression plane: current story quest IDs are
not present in tarkov.dev's ordinary task endpoint. Overlay story objectives
therefore retain their own IDs and owner quest (`sourceQuestId`, or the chapter
quest for chapter-native objectives). They are not missing trader-task joins.
Chapter requirements, mutual exclusions, and ending assignments form the story
graph. `questUnlocks` are typed cross-plane edges into the ordinary task DAG.
Multiple chapters unlocking the same task are one `any`/OR gate, with an
evidence path retained for each edge. Unresolved target task IDs block goal
planning; absent edges are never inferred from names or descriptions.

`compileProgressionGoals()` preserves those namespaces in its receipt:
`taskIds[]`, `storyTargets[]`, `storyAlternativeGates[]`, and ordered
`prestigeStages[]`. Prestige stages are not flattened across future resets.
Unknown endings, prestige levels beyond the pinned dataset, and missing
prestige task references emit blockers. The service must evaluate player story
state before persisting ending/prestige input and expose story requirements
separately rather than treating story IDs as task IDs. Story requirements may
appear in a critical-path receipt before they are schedulable as raids; the
service must not invent map or constraint semantics to force them into
`Plan.raids`.

Filtering overlay-disabled tasks also removes and receipts stale prerequisite
edges that still target those rows; leaving them would corrupt graph integrity,
while silently retaining disabled tasks would make them executable. PvE prestige
uses the documented regular prestige definition only as an explicit source
fallback. Missing PvE prestige-task references remain blockers.

## 2. Cross-cutting decisions (recorded deviations)

- **SQLite driver: `node:sqlite` (`DatabaseSync`), NOT better-sqlite3.** It is stable in Node 24 and ships built-in; zero native-compile risk on this machine; same synchronous embedded class. No new native deps anywhere.
- **Local mutable data lives in `data/local/`** (gitignored): `data/local/config.json` (profiles, active profile, tokens), `data/local/profiles/<profileKey>.sqlite` (one DB per profile). `profileKey = "<accountLabel>-<gameMode>"`, e.g. `main-regular`, `main-pve`, `alt-regular`.
- **Ports:** desktop control `3140` (env `TAC_DESKTOP_CONTROL_PORT`, loopback only), service `3141` (env `TAC_PORT`), agent `3142` (env `TAC_AGENT_PORT`), monitor `3143` (env `TAC_MONITOR_PORT`), vite dev `5173` (proxies `/api` + `/ws` → 3141).
- **Monitor (`@tac/monitor`, `corepack pnpm monitor`):** a legacy T0 WS-consumer prototype. Its useful timers and alerts now live in Raid Workspace/the compact panel; it never reads logs or the game itself.
- **Node WebSocket:** use the global `WebSocket` (Node ≥22) for clients; `@fastify/websocket` server-side.
- **Committed fixtures never contain real profile ids / account ids** — replace with fake 24-hex ids when excerpting real logs.
- **Nothing ever touches the EFT process/memory/input (T4)**; settings writes only game-closed with timestamped backups (T1-write).

## 3. Shared event vocabulary

`@tac/state-engine` exports a typed emitter. Event names and payloads (also the WS wire format, §5.3):

| Event | Payload |
|---|---|
| `raid.created` | `{ sid, ts }` (queue entered) |
| `raid.confirmed` | `{ sid, map, mode, ts }` |
| `raid.started` | `{ sid, map, mode, ts }` |
| `raid.ended` | `{ sid, map, mode, ts, durationSec, outcome }` outcome: `survived\|died\|unknown`; `durationSec` is nullable/non-negative and an event older than the active `raid.started.ts` is ignored |
| `quest.changed` | `{ taskId, status, ts }` status: `started\|completed\|failed` (log types 10/11/12) |
| `flea.sale` | `{ itemName, amount, ts }` |
| `position` | `{ map, x, y, z, filename, ts }` |
| `profile.detected` | `{ profileId, mode, ts }` mode is a `SessionMode` (may be `pvp-season`/`unknown`) |
| `session.quarantined` | `{ mode, kind, ts }` kind: `session\|profile\|quest\|raid\|flea` — activity on a quarantined session plane, suppressed and counted, never ingested |
| `patch.detected` | `{ version, ts }` (log-folder version differs from snapshot) |
| `state.changed` | `{ reason, ts }` (any store mutation — UI refresh signal) |
| `connector.detected` | `{ connectorId, capability, installed, configPath?, ts }` (auto-detect sweep on service start) |
| `connector.reading` | `{ connectorId, capability, settingsHash?, ts }` (a provenance-tagged read landed) |
| `source.status` | `{ id, up, apiVersion?, lastFetch?, cacheAgeSec?, quota?: { readsRemaining?, writesRemaining?, resetsAt? }, lastError?, ts }` (a remote source's status changed) |

## 4. SQLite schema contract (DDL — the insights/state boundary)

`@tac/state-engine` owns migrations; `@tac/insights` queries the same file read-only via `node:sqlite`. Tables (per-profile DB, so no profile column):

```sql
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- keys: level, xpOffset, prestige, faction, progressEpoch, gameMode,
--       goals (JSON Goal[]), weights (JSON PlannerWeights), learnedWeights (JSON),
--       tarkovTrackerToken? (config.json preferred), lastLogCursor (JSON)
CREATE TABLE IF NOT EXISTS task_state (
  task_id TEXT PRIMARY KEY, complete INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0, ts TEXT);
CREATE TABLE IF NOT EXISTS objective_state (
  objective_id TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0,
  complete INTEGER NOT NULL DEFAULT 0, ts TEXT);
CREATE TABLE IF NOT EXISTS hideout_state (station_id TEXT PRIMARY KEY, level INTEGER NOT NULL, ts TEXT);
CREATE TABLE IF NOT EXISTS trader_state (trader_id TEXT PRIMARY KEY, level INTEGER NOT NULL DEFAULT 1, rep REAL NOT NULL DEFAULT 0, ts TEXT);
CREATE TABLE IF NOT EXISTS raids (
  id INTEGER PRIMARY KEY AUTOINCREMENT, sid TEXT, map TEXT, mode TEXT,
  queued_at TEXT, started_at TEXT, ended_at TEXT,
  queue_sec REAL, duration_sec REAL,
  outcome TEXT NOT NULL DEFAULT 'unknown',   -- survived|died|unknown
  source TEXT NOT NULL DEFAULT 'live',       -- live|backfill
  version TEXT);
CREATE TABLE IF NOT EXISTS raid_annotations (
  raid_id INTEGER PRIMARY KEY,
  -- deprecated columns retained for existing profile DB compatibility:
  intention TEXT, death_cause TEXT, loadout_tier TEXT, loot_tier TEXT,
  squad_size INTEGER, raid_rating INTEGER, confidence TEXT NOT NULL DEFAULT 'medium',
  raid_xp INTEGER, notes TEXT,
  tags TEXT NOT NULL DEFAULT '[]', objectives_advanced TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS raid_plan_snapshot (
  raid_id INTEGER PRIMARY KEY, plan_hash TEXT NOT NULL,
  captured_at TEXT NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS raid_pulses (
  id INTEGER PRIMARY KEY AUTOINCREMENT, session_key TEXT NOT NULL, sid TEXT,
  raid_id INTEGER, score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5),
  elapsed_sec INTEGER NOT NULL CHECK(elapsed_sec >= 0), ts TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS quest_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL,
  status TEXT NOT NULL, ts TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'live');
CREATE TABLE IF NOT EXISTS flea_sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT, item_name TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0, ts TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, raid_id INTEGER, map TEXT,
  x REAL, y REAL, z REAL, filename TEXT, ts TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS calibrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, -- level|xp
  value REAL NOT NULL, ts TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS perf_samples (
  id INTEGER PRIMARY KEY AUTOINCREMENT, raid_id INTEGER, map TEXT, ts TEXT NOT NULL,
  fps_avg REAL, fps_p1 REAL, frametime_p50 REAL, frametime_p95 REAL, frametime_p99 REAL,
  source TEXT NOT NULL DEFAULT 'presentmon');
-- M9 connectors provenance store; the environment↔outcome join key for M6.3 attribution.
CREATE TABLE IF NOT EXISTS connector_reading (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  connector_id TEXT NOT NULL,          -- "eft-config" | "wootility" | "manual-capture" | …
  capability TEXT NOT NULL,            -- capability enum (see §5.6)
  captured_at TEXT NOT NULL,           -- ISO-8601 (ConnectorReading.capturedAt)
  game_version TEXT,                   -- nullable (ConnectorReading.gameVersion)
  settings_hash TEXT,                  -- stable content hash; the environment↔outcome join key
  raid_id INTEGER,                     -- optional FK to raids.id for per-raid attribution
  data TEXT NOT NULL,                  -- JSON payload (ConnectorReading.data)
  source TEXT NOT NULL DEFAULT 'connector');  -- connector|manual
CREATE INDEX IF NOT EXISTS idx_connector_reading_cap ON connector_reading(capability, captured_at);
CREATE INDEX IF NOT EXISTS idx_connector_reading_hash ON connector_reading(settings_hash);
CREATE TABLE IF NOT EXISTS story_progress_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL,
  reason TEXT NOT NULL, progress TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_story_progress_history_ts ON story_progress_history(ts);
-- M10 sources quota ledger; persists the shared external-API budget across restarts
-- (esp. TarkovTracker's 1000 reads / 100 writes per day, shared with the user's other tools).
CREATE TABLE IF NOT EXISTS source_quota (
  source_id TEXT PRIMARY KEY,           -- "tarkovtracker" | "tarkov-dev-json" | …
  reads_remaining INTEGER,              -- nullable until first response teaches us the limit
  writes_remaining INTEGER,
  resets_at TEXT,                       -- ISO-8601 reset instant (from X-RateLimit-Reset)
  updated_at TEXT NOT NULL);            -- ISO-8601 of last header fold
```

Store API (state-engine exports): `openProfile(profileKey, opts?) → ProfileStore` with typed getters/setters over the above, `toPlayerState(): PlayerState` (the planner input, already defined in `@tac/planner` state.ts), `importTarkovTracker(progressJson)`, event emitter per §3.

## 5. Service REST + WS API (`apps/service`)

All routes JSON; zod-validated; errors `{ error: string }` with proper status.

### 5.1 Core
- `GET /api/health` → `{ ok, version, snapshotVersion, profileKey, gameMode }`
- `GET /api/profiles` / `POST /api/profiles/select { profileKey }`
- `GET /api/state` → full store dump (level, xp estimate + confidence, tasks, hideout, traders, prestige, epoch)
- `GET /api/state/progression-status` → TarkovTracker configuration/schedule state plus the latest reconciliation receipt (`authority`, `writeOwner`, timestamp, cache flag, applied counts, and local values superseded upstream)
- `POST /api/state/manual` → partial updates `{ level?, faction?, prestige?, hideout?, traders?, tasks? }` (M2.6 quiz/manual)
- `POST /api/state/import/tarkovtracker { token }` → seed from .org (M2.1/M2.7)
- `GET /api/story` → reconciled story dataset + canonical player evaluation.
  The evaluation includes chapter status (`not-started`, `in-progress`,
  `complete`, or `blocked`), canonical completed objective/chapter IDs, invalid
  IDs, unresolved route-decision count, Wiki evidence revisions, and blockers. Mutually exclusive story stages
  form one required OR unit rather than an impossible all-branches requirement.
- `POST /api/story/progress` validates stage and decision IDs against the active
  reconciled story before writing; unknown IDs return 400 and persist nothing.
  `{ reset:true }` clears the profile's manual story stages and decisions before
  validation. The web Storyline workspace writes here; local browser storage is
  only an optimistic/offline fallback, never the durable authority.
- Every changed story write atomically inserts the prior `{stages,decisions}`
  document into `story_progress_history`; the newest 200 versions are retained.
  `GET /api/story/history` returns the newest 50 versions for audit/recovery UI.
  Dataset/overlay refreshes do not write this state.
- `GET /api/graph/summary` → task counts, kappa/LK remaining
- `GET /api/preparation/maps` → the ordered Shoreline/Icebreaker/Labyrinth/Lab/
  Customs/Factory/Reserve/Lighthouse/Interchange/Woods/Ground Zero/Streets map
  buckets. Each contains incomplete canonical objective projections for tasks
  whose start was observed in EFT logs, plus the next required map-backed step
  in each unlocked Storyline chapter from durable manual Storyline progress. A
  `source` discriminator (`task` or `storyline`) keeps the two lanes distinct. Task entries include task,
  trader, derived status, optionality, current objective progress, minimum level,
  and Wiki URL. Multi-map objectives are repeated by design. Completed tasks and
  objectives are excluded; incomplete/available/locked tasks and mapless
  objectives are not guessed into an active location. Storyline entries require
  an explicit Wiki-evidenced map and never infer one from prose. TarkovTracker's public
  progress payload does not currently carry a reliable active-task flag, so it
  must not be inferred from `complete:false`.
- `GET /api/graph/tasks` → the complete reconciled ordinary-task graph. Each
  node includes canonical task/trader/map identity, Wiki link, direct-unlock
  count, Kappa/Lightkeeper and active-goal membership, and one status. Statuses
  `completed`/`failed` come from progression state, `started` comes from an EFT
  log event, and `available`/`blocked`/`locked` are explicitly derived from the
  dependency graph and known player state; the API never represents derived
  availability as log-observed. Edges are typed `requirement` or `failure`.
  The response also carries the active snapshot/overlay receipt, the matching
  revision-pinned ordinary-task Wiki audit summary, progression reconciliation
  status, and last log-sync timestamp. A Wiki conflict is visible evidence and
  never an invisible runtime override.
  `GET /api/graph/tasks?q=<text>` is the bounded task search used by custom
  goals.
- `GET /api/graph/tasks/:taskId` → expandable canonical detail: prerequisites
  and satisfaction, objectives and known progress, direct unlocks, tasks this
  completion fails, competing tasks that can lock it out, trader gates, delays,
  XP, and the EFT Wiki evidence link.

Trader-gated task availability is fail-honest. A derived `available` node means
all known task, player-level, and imported trader gates are satisfied; the UI
labels this “requirements met” because EFT emits no task-available event. A
derived `unverified` node has satisfied graph gates but lacks the trader state
needed to evaluate at least one trader requirement. Known-unsatisfied trader
gates remain `blocked`. Detail responses normalize every gate with its required
value, imported current value, and `true`/`false`/`null` satisfaction.

The Story/Endings graph consumes `/api/story`. It renders only explicit chapter
requirements, ending assignments, and typed chapter→ordinary-task unlocks.
Chapter array order is presentation order, not an implicit dependency edge.
Ordinary EFT task events do not prove completion of chapter-native story
objectives.

The ordinary-task graph client must preserve edge direction and render it
top-to-bottom on an interactive pan/zoom canvas. Selecting a task highlights
its complete ancestor-and-descendant chain; isolation shows that full chain
without silently retaining goal or presentation filters. Node badges may show
direct-unlock impact, but must not relabel that local count as the planner's
goal-conditional marginal route value.

The Tasks workspace presents the same `/api/graph/tasks` response through
List, Traders, Maps, and Graph lenses. Search, goal scope, status, trader, map,
and impact filters have identical semantics across lenses; group summaries are
derived client-side from that response rather than maintained as a second task
dataset. These views are read-only. Manual completion correction remains in
TarkovTracker, whose writes remain owned by TarkovMonitor. It may trigger the
existing read-only log/API reconciliation routes and navigate between linked
prerequisites, unlocks, and competing branches, but it does not write task
completion back to TarkovTracker. The graph response reports progression API
availability and distinguishes the session plane from its reference-world mode.
Seasonal profiles accept only their `SZN_` TarkovTracker read feed and keep a
visible scope warning while the regular reference world is used for inspection.
The response reports TarkovTracker's own total/completed task counts separately
from the fallback graph count. Goal membership and planning remain parked until
a verified Seasonal world exists.

### 5.2 Planning
- `GET /api/goals` → persisted `goals`, `weights`, default status, the canonical four-ending/available-prestige catalog, and a compiler `receipt`. `POST /api/goals { goals: Goal[], weights?: PlannerWeights }` accepts Kappa, Lightkeeper, selected ending, prestige N, level N, and custom task goals. It compiles before writing; blockers return 409 and persist nothing. The receipt contains task/story totals, up to 12 next canonical story targets with unresolved branch conditions, cross-plane story OR gates, and sequential prestige stages. `PlannerWeights = { task, xp, criticality, loyalty }` (`loyalty` omitted on write → schema default). Weights are internal global utility coefficients; there is no per-map preference/cost input.
- `GET /api/plan?horizon=10` → `Plan` (planner) + the same compiler `goalReceipt` + foresight warnings attached per raid + plan hash + `mapNames` (selected and alternative map ids → display names) + mission evidence/calibration status. The plan uses the compiled task closure; canonical story-only targets remain in the receipt until their scheduling semantics are verified. Each raid carries `mapOpportunity { compatibleTasks, pinnedTasks, anyMapTasks }`; each task carries `value { total, effortAdjusted, components { completion, experience, progression }, experience, downstreamGoalTasks, directUnlocks[], requiredFor[] }`. `total` is value before difficulty; `effortAdjusted = total / estimatedRaids` is the immediate candidate contribution. Each raid also carries `routeValue { immediate, followOn, total, lookaheadDiscount, newlyAvailableTasks[], freeTasksUnlocked[] }`, where `total = immediate + lookaheadDiscount × followOn`, and may carry the next two ranked alternatives using route-utility delta. `Plan.route` summarizes immediate/lookahead/total utility, selected map sequence, unlock events, and relevant projected `levelThresholds[]`; a cleared threshold is a level projection, not a claim that every task prerequisite is satisfied. Task `value.components` includes `loyalty` (rep progress toward unmet Kappa loyalty targets, 0 otherwise) and `requiredFor` may be `"loyalty"` for rep-motivated tasks outside the goal set. With a kappa goal active, `Plan.loyaltyProgress { perTrader[] { trader, name, reputation, targetReputation, requiredPlayerLevel, met, projectedRaid }, fence { name, reputation, targetReputation, met, guidance }, allMet }` reports the SPEC #12 trader-progression receipt; the kappa goal resolves to the 1.1 rework anchors (OR-groups follow the player's own branch), never the retired 257-flag path, falling back to legacy flags only on pre-rework graphs.
- `GET /api/mission` → route-evidence status. `evidence` includes captured and
  evaluable plan counts, reviewed count and `reviewCoverage`; raid-level
  `planHits/planHitRate`; objective-level
  `objectiveOpportunities/objectiveAdvances/objectiveHitRate`; average advances
  per reviewed raid; evidence freshness; per-objective/map/task samples; recent
  reviewed history; and recurring map/task `bottlenecks[]`. A bottleneck carries
  observed and Laplace-smoothed hit rates plus `lowConfidence`. Plans with no
  actionable expected objectives are not evaluable. Captured unreviewed raids
  are coverage gaps and never enter performance denominators.
- `POST /api/mission/calibration { enabled }` → explicitly enables or disables review-confirmed effort calibration; the default is disabled and the minimum matching sample floor is 3
- `GET /api/quartermaster?raids=5` → `AcquisitionPlan` (§7)
- `GET /api/preparation` / `PUT /api/preparation` → profile-scoped manual
  ownership, budget, loss limit, and confirmations (§7). Writes affect the
  on-demand acquisition projection only; they do not mutate TarkovTracker.
  Raid Preparation also renders up to three upcoming incomplete objectives per
  unlocked story chapter from `GET /api/story`; each opens a Wiki-linked detail
  briefing with requirement, map, ending/unlock metadata, and canonical IDs.
- `GET /api/foresight` → all pending irreversibility warnings for current goals

### 5.3 Events
- `GET /ws` (WebSocket): server pushes `{ type: <event name §3> | "plan.updated", payload, ts }`. On connect, sends `{ type: "hello", payload: { profileKey } }`.

### 5.4 Environment & insights
- `GET /api/environment/settings` → current EFT settings + diffs vs recommended profiles
- `POST /api/environment/settings/apply { profile }` → 409 if game running; backs up first
- `GET /api/environment/nvidia` → detected GPU/driver + recommendations
- `GET /api/environment/perf` → per-map FPS percentiles, regressions
- `GET /api/environment/runtime` → on-demand Companion service CPU/RSS/heap,
  demand-gated telemetry state, log-access mode/path, and the duration/result of
  the last explicit log pull. It performs no SMB scan and never reads the OBS
  recording share.
  Packaged builds default to on-demand log access (`TAC_NO_WATCH=1`); a missing
  parent-process environment must never turn a mapped drive into a one-second
  poll target.
  The response also carries `experiment`: pairing/listener readiness and durable
  host/batch/record counts from the global experiment database. Zero records is
  an honest not-yet-paired state, not a zero-valued performance sample.
- `GET /api/environment/experiment` → persisted manual HERO/ZOE setup,
  baseline-readiness boolean, explicit blockers, and durable storage counts.
- `PUT /api/environment/experiment/setup` → validates and records the manual
  baseline gate, BIOS/NIC versions, GameFirst mode/evidence metadata, selected
  regions, ZOE workload mode, and notes. The server owns `updated_at`. This is
  metadata only: it does not remotely read or alter HERO, GameFirst, or router
  state. `OBSERVE_ONLY` GameFirst requires an explicit A/A qualification;
  `MANAGED` is always a treatment and cannot qualify as the direct baseline.
  An `UPDATED_VERIFIED` gate also requires non-empty exact BIOS and NIC-driver
  versions; updater status alone is not sufficient evidence. A configured
  listener remains blocked until at least one authenticated HERO batch has been
  durably accepted.
- `GET /api/telemetry/current|history` → host/GPU samples. Polling is kept alive
  only while the Live performance tab expresses interest; a generic app
  WebSocket is not telemetry demand. Sampling idles out after 30 seconds.

### 5.4.1 Dual-PC telemetry ingest

The experiment ingest plane is separate from the ordinary local Companion API.
It listens only when `TAC_TELEMETRY_TLS_KEY`, `TAC_TELEMETRY_TLS_CERT`,
`TAC_TELEMETRY_TLS_CA`, and `TAC_TELEMETRY_HERO_FINGERPRINT` are all present;
partial configuration fails service startup. The default dedicated port is
7443. TLS 1.2+, CA validation, and the pinned HERO SHA-256 certificate
fingerprint are mandatory. There is no plaintext fallback.

- `POST /v1/batches` accepts schema-version-1 contiguous records, at most 128
  records and 64 KiB per request. Identity is `(host_id, boot_id, sequence)`.
  Exact retries return the prior durable acknowledgement; reused sequences with
  different content return 409.
- `POST /v1/clock` returns the server receive/send UTC-nanosecond anchors for
  the four-timestamp exchange. Raw source timestamps are never rewritten.
- Payload schemas reject raw log lines, account/session tokens, player IDs,
  public IPs, unrelated command lines, and packet payloads. Missing counters
  remain SQL `NULL` and carry `SOURCE_MISSING`; they are never coerced to zero.

The global `telemetry/experiment.sqlite` database is intentionally outside all
character profiles. It uses WAL mode and owns hosts, boots, configuration
snapshots, experiments, conditions, game runs, raids, one-second metric/frame
rows, probes, privacy-safe EFT segments, events, agent health, clock exchanges,
and ingest receipts.

The first HERO collector slice is `apps/hero-collector`: a self-contained
Windows x64 executable with no inbound listener. It emits schema-v1
`metric_1s` and `agent_health` pairs at 1 Hz, maintains contiguous boot-scoped
sequences, spools at most 256 MiB locally, retries idempotently, and performs a
clock exchange every 30 seconds. Unimplemented GPU/disk/frame sources remain
`NULL`/`SOURCE_MISSING`; they are not inferred.
- `GET /api/environment/ammo?caliber=` → ammo tier table (from snapshot)
- `GET /api/insights/raids` → survival by map/hour/duration, session rhythm
- `GET /api/insights/economy` → flea income curve, net-worth estimates
- `GET /api/insights/fingerprint` → playstyle fingerprint feature vector (M7.3; feeds agent M4.5)
- `GET /api/insights/networth?goal=<rubles:5e7|level:40|kappa|tasks:150>` → net-worth trajectory + goal-ETA (M7.4)
- `GET /api/insights/attribution` → config↔outcome attribution (settings-hash change vs survival/FPS), joined on `connector_reading` provenance (M7.6)
- `GET /api/insights/highlights?raidId=<id>|?limit=<n>` → per-raid highlight index (M7.5)
- `GET /api/ledger?limit=<n>` → versioned raid observations plus dataset coverage and the sorted reusable `tags[]` catalog
- `PUT /api/ledger/:raidId/annotation` → durable manual evidence for a raid
- `PUT /api/ledger/:raidId/review` → atomically records outcome and manual evidence
- `GET /api/raid/pulse` → current active raid's timestamped 1–5 pulse samples
- `POST /api/raid/pulse { score }` → append a live pulse; `409` between raids

Ledger observations join the canonical raid row with counts of position,
quest, performance, connector, and live-pulse evidence plus an optional annotation.
Reviews accept `outcome`, nullable `raidXp`, nullable `durationSec`,
`objectivesAdvanced[]`, nullable `notes`, and `tags[]`. The service updates the
canonical raid duration when a correction is supplied. New live raids attach
the raid-start plan snapshot so Review can compare expected objectives with the
player's reported actual progress. Review shows only objectives valid for the
observed map plus true any-location objectives; service map identity resolves
EFT log aliases to canonical tarkov.dev IDs before filtering.
Coverage distinguishes incomplete records from completed raids and
reports complete lifecycle capture (map, queue, start, end, duration) separately
from quest, outcome, annotation, position, and performance evidence.
Mission evidence is derived only from completed raids that have both a
raid-start plan snapshot and an explicit Review. Unreviewed planned raids do
not enter the Plan Hit Rate denominator and never count as objective misses.
A raid is a plan hit only when Review confirms at least one expected planned
objective advanced; unrelated selected progress is not a hit. Objective
conversion divides expected-objective advances by expected-objective
opportunities across reviewed, evaluable raids. Bottleneck ordering uses
Laplace smoothing `(advances + 1) / (attempts + 2)` so sparse zeroes do not
outrank repeated evidence; fewer than five reviewed raids remains low confidence.

### 5.5 Agent proxy
- Service does **not** embed the LLM. `apps/agent` runs on 3142; service proxies `POST /api/agent/chat`, `POST /api/agent/briefing { raidIndex }`, `POST /api/agent/debrief { raidId? }`, and `GET /api/agent/health` to it. A missing agent process returns 503; an unavailable model does not block briefing/debrief because the agent returns deterministic evidence-backed prose.

### 5.6 Connectors (`@tac/connectors` via `apps/service`)
- `GET /api/connectors` → `[{ id, vendor, capabilities, riskTier, health }]` (registry.list + healthAll)
- `GET /api/connectors/detect` → auto-detect sweep: `[{ id, installed, configPath?, version? }]`
- `GET /api/connectors/capabilities` → the capability enum (below) + which connectors satisfy each
- `GET /api/connectors/read?capability=<cap>&prefer=<id?>` → `ConnectorReading` (resolve-then-read; 404 if unsatisfiable, 409 if `prefer` mismatch)
- `POST /api/connectors/manual { capability, payload }` → wraps a user-supplied payload as a `ConnectorReading` (manual-capture)
- WS `/ws` pushes `connector.detected` / `connector.reading` (§3)
- *Reserved, not live:* `POST /api/connectors/write { capability, patch, prefer? }` — opt-in, backs up first, returns `WriteResult` with revert. The `game-config` write path is implemented in `@tac/connectors` (M9.5: backup-first, game-closed) but stays gated off — the service exposes no write route in this slice.

Capability enum (bind once — shared by DDL `capability`, the REST `capability` param, and the TS `Capability` union in `@tac/connectors`):
`game-config | keyboard-actuation | audio-mix | gpu-3d-profile | display-config | perf-telemetry | tracker-sync | manual-capture`

### 5.7 Sources (`@tac/sources` via `apps/service`)
- `GET /api/sources` → `[{ id, kind, baseUrl, capabilities }]` (registry.list)
- `GET /api/sources/status` → `[{ id, up, apiVersion?, lastFetch?, cacheAgeSec?, quota?, lastError? }]` (registry.status — the M10.3 status-view data)
- `GET /api/sources/read?source=<id>&capability=<cap>` → `SourceReading` (cache-first, conditional, budget-aware; 404 unknown source, 400 if the source can't satisfy the capability, 429/503 surfaced as `{ error }` when quota-refused)
- WS `/ws` pushes `source.status` (§3) on any source status change
- Source capability enum (bind once — shared by the TS `SourceCapability` union in `@tac/sources`): `game-data | prices | progress-read | story | submit`
- *Read-only in this slice: no submit/write route (M10.4 `submit` is opt-in, default-off).*

### 5.8 Desktop control (`apps/desktop` → `apps/streamdeck`)

The Electron main process binds `127.0.0.1:3140` only. Every route except
`GET /health` requires `x-tac-control: stream-deck`; no CORS permission is
emitted. The bridge proxies service actions through the service port selected
by Electron, so Stream Deck never needs to discover a fallback port.

- `GET /health` → `{ ok: true }`
- `GET /raid` → proxy of `GET /api/raid/pulse`
- `POST /main` → show/focus the full application
- `POST /panel` → show/focus the live compact Raid Panel
- `POST /review` → show/focus the compact latest-raid Review
- `POST /hide` → hide Companion windows without quitting sidecars
- `POST /restart` → restart supervised Companion sidecars
- `POST /quit` → gracefully quit the desktop shell and its supervised sidecars
- `POST /sync` → proxy one cursor-based `POST /api/sync`
- `POST /pulse/:score` → proxy `POST /api/raid/pulse { score }`, where score is 1–5

This is a T0 local control surface. It performs no EFT input automation and
never writes TarkovTracker. A pulse is accepted only while the service reports
an active raid; otherwise the existing service `409` is preserved.

## 6. Web app (`apps/web`)

Vite + React 19, TS. Dev: proxy `/api` + `/ws` to 3141. Build output
`apps/web/dist` is served by the service at `/`. The dark,
second-monitor-readable shell is organized as **Next → Raid Workspace →
System**. Raid Workspace switches emphasis without changing destination: live
operations when `raid.started` is active, then latest-completed review, Ledger,
analytics, and adaptation after `raid.ended`. The compact Electron panel reuses
the live state model and the same latest-raid Review contract; the private-safe
`/overlay/raid` route remains read-only. Live state
arrives over WS and hydrates from `/api/state`; on-demand **Sync** pulls new log
bytes before refreshing the projection.

## 7. Quartermaster output shape (M3.5, `@tac/planner`)

```ts
interface AcquisitionItem {
  itemId: string; name: string; count: number; fir: boolean; reusable: boolean;
  forTasks: { id: string; name: string }[];
  route: { kind: "flea"|"trader"|"barter"|"craft"|"find-in-raid";
           detail: string; unitCost?: number; totalCost?: number;
           levelGate?: number; traderGate?: string;
           craftStation?: string; craftMinutes?: number;
           raidIndex?: number /* find-in-raid: which planned raid */ };
  alternatives: AcquisitionItem["route"][];
  reasons: string[];
  ownedCount: number; shortage: number; remainingCostRubles: number;
  replacementExposureRubles: number; ready: boolean;
  status: "ready"|"owned"|"acquire"|"find"; craftAvailable: boolean;
}
interface AcquisitionPlan {
  raids: number; items: AcquisitionItem[];
  totalRubles: number; craftSchedule: { itemId: string; station: string; startBy: string; minutes: number }[];
  economy: {
    budgetRubles: number|null; requiredSpendRubles: number;
    budgetRemainingRubles: number|null; budgetShortfallRubles: number;
    replacementExposureRubles: number; maxLossRubles: number|null;
    overLossLimitRubles: number; immediateLines: number; readyLines: number;
  };
}
interface PreparationState {
  schemaVersion: 1; budgetRubles: number|null; maxLossRubles: number|null;
  owned: Record<string, { total: number; fir: number }>;
  ready: string[]; updatedAt: string|null;
}
```

`owned[itemId].total` includes the FIR subset; `fir <= total` is enforced.
Ordinary shortages consume `total`, while FIR shortages consume only `fir`.
Long-term/free-task lines do not consume the immediate budget. Replacement
exposure covers required weapon/worn-equipment lines, not secure-container
keys. Ownership is explicit player evidence, never inferred from the EFT
process, TarkovTracker progression, or logs.

## 8. Agent (`apps/agent`) contract

- Uses `@anthropic-ai/claude-agent-sdk` (rides Claude Code auth on this machine; honors `ANTHROPIC_API_KEY` when set). Every game fact must come from a tool call (service API); system prompt forbids unsourced game claims.
- Tools: `get_state`, `get_plan`, `get_quartermaster`, `get_story`, `get_foresight`, `set_goals`, `lookup_task`, `wiki_cite`.
- `POST /chat { message, sessionId? }` → `{ reply, toolCalls[] }`.
- `POST /briefing { raidIndex }` and `POST /debrief { raidId? }` return
  `{ narrative, briefing|debrief, evidence, sources[], generatedBy, modelError?, truncated, toolCalls[] }`.
  The agent fetches and freezes the evidence packet before invoking the model;
  the model receives no tools for this narration pass and may state only packet
  facts with `[source]` tags. Briefings stay under 200 words. When narration
  fails, `generatedBy:"deterministic"` and the packet-derived fallback return
  200; service/data failures still surface as errors.
- Replan pipeline: subscribes to service `/ws`; on `raid.ended` → refetch plan → generate briefing for next raid → POST notification back to service (`POST /api/notify` broadcast as WS `notice`).
- **Mock mode** (`TAC_AGENT_MOCK=1`): deterministic canned model layer so tests run without any Claude auth.
- Observed calibration proposals (M4.5): a pure, deterministic agent function may suggest bounded global `task`/`xp` emphasis changes from sufficient reviewed evidence, each with a rationale, via `GET /propose-weights`. It never proposes per-map costs and persists nothing; activation requires explicit confirmation through `POST /api/goals`. Sparse or low-confidence evidence yields no change.

## 9. Environment package facts (from research/06)

Builder must read [docs/research/06-environment-paths.md](../research/06-environment-paths.md) for verified paths: EFT install (registry `HKLM\SOFTWARE\WOW6432Node\...\EscapeFromTarkov` `InstallLocation` — verified live; launcher-config fallback), `<install>\Logs\log_<date>_<version>\*` streams, EFT graphics/game settings files (plain JSON on disk), NVIDIA DRS store, screenshots folder `%USERPROFILE%\Documents\Escape From Tarkov\Screenshots` (filename encodes position+quaternion — may not exist until first screenshot; watcher must re-arm on folder creation). PresentMon: ingest CSV if the user runs it; never bundle binaries.

## 10. Definition of done (every wave)

`corepack pnpm typecheck` and `corepack pnpm test` green · new logic ≥80% covered where practical · README.md per package (what/why/tier/how-to-test) · SPEC-n doc updated to match reality · no new native/node-gyp dependencies.
