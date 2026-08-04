# KORD BREACH seasonal identity — safe-source audit (SPEC backlog #11)

**Observed:** 2026-08-04 (season launched 2026-08-03)
**Local EFT version:** `1.1.0.0.46624`

This is dated evidence, not a roadmap. Current decisions live in
`NORTH-STAR.md`; forward work lives in `SPEC.md`; the binding quarantine
contract lives in `docs/spec/CONTRACTS.md` §1.1/§3.

## 1. The logs expose a stable seasonal identity (T1, verified on real sessions)

Verified in this player's real HERO logs across four 1.1 sessions:

| Marker | Value | Where |
|---|---|---|
| Session mode line | `Session mode: PvpSeason` (vs `Regular` / `Pve`) | application log; fires on every character switch, sessions freely mix modes |
| Seasonal profile id | `6a717bd5…` (distinct from main PvP `6101be32…`, same AccountId) | `CompleteSelectedProfile ProfileId:… AccountId:…` |
| Backend gateway | `gw-pvp-season.escapefromtarkov.com` (vs `gw-pvp.`) | backend log, every request of a seasonal session |
| Season endpoints | `/client/season/active`, `/client/battle-pass/active`, `/client/seasonal-perks/list` | backend log |

Mixed-mode sessions are real and common (observed: Regular → PvpSeason →
Regular inside one game session), so **mode attribution must be windowed by
`Session mode:` transitions, never per session folder**.

## 2. Incident: pre-fix aliasing contaminated the main profile (repaired)

Until 2026-08-04, `normalizeMode` mapped any non-PvE mode string to `regular`.
Result: three seasonal raids (rows 237–239) and eleven seasonal quest events
(473–483, including one completion that falsified a task timestamp) were
written into `main-regular.sqlite` on Aug 3–4. Damage was limited by luck —
every seasonal-touched task was already complete on the main profile.

- **Fix (shipped):** `SessionMode` plane (`regular|pve|pvp-season|unknown`),
  fail-closed normalization, windowed watcher/backfill quarantine with
  receipts (`PumpSummary.quarantined`, `BackfillResult.eventsQuarantined`,
  `session.quarantined` event), cursor carries the mode across restarts, and
  `recordRaid` refuses non-GameMode drafts. Covered by committed fixture
  `log_2026.08.04_0-33-13_1.1.0.0.46624` (fake ids) + tests.
- **Repair:** `node scripts/repair/2026-08-04-seasonal-contamination.mjs`
  (backup-first, idempotent, sid-verified).

## 3. Ecosystem status (as of 2026-08-04)

| Source | Seasonal support | Detail |
|---|---|---|
| json.tarkov.dev | **Provisional** | `/endpoints` advertises `pvp-season` gameMode; deployed from *unmerged* tarkov-data-manager PR #848; content is currently "regular minus 27 Arena tasks", no KORD task line / battle pass; identifier `pvp-season` |
| api.tarkov.dev (GraphQL) | **None** | `enum GameMode { regular pve }` unchanged; endpoint was hard-down on patch day |
| TarkovTracker | **None, in progress** | issue #639 ("huge undertaking", no ETA); DB constraint forbids a third mode today; expect a separate `SEASON_`-style token when it ships (tokens are per-mode since PR #608) |
| TarkovMonitor | **Broken on seasonal** | issue #187: `Enum.Parse` throws on `PvpSeason`, log chunk dumped as error; per-profileId token map means TT writes likely fail closed, unverified. Local install predates 1.1 |
| tarkov-market.com | Site-only | season PMC support in UI; public API has no season parameter |

**Watchlist (gates for seasonal ingestion):**
1. tarkov-data-manager **PR #848 merges** → `pvp-season` world data becomes official; then stage `data/snapshots/<ver>/pvp-season/` via the normal stage→validate→activate gate.
2. GraphQL `GameMode` enum gains a seasonal value.
3. TarkovMonitor **#187 fixed + release** → safe seasonal detection upstream; update `C:\TarkovMonitor`.
4. TarkovTracker **#639 ships** → third game mode + new token type; config must model N modes, not 2.

## 4. Season mechanics that change planning (from patch research, dated)

- Seasonal character: PvP-only, fully separate progression, **no merge-back at
  season end** (wiped; ~Oct–Nov, in-client timer is authoritative). Permanent
  account-wide reward unlocks (KORD task line, level milestones) are lost if
  unearned when the season ends → deadline-aware prioritization.
- Fixed global modifiers (Season 1): no insurance, no-FiR hideout, +25% raid
  XP, crafting 50% faster, armor shortage, Black Division AI. Personal
  modifiers are a locked point-budget choice at creation.
- **Main-mode planner impacts (already live in 1.1 data):** side tasks
  regrouped under trader LL gates; trader sales-volume LL requirement removed,
  rep recalculated upstream (re-sync from TarkovTracker, don't recompute);
  "eliminate Scavs" no longer counts bosses/Raiders/Rogues; squad-shared task
  progress exists; economy constants changed (trader buy +25%, sellback −20%,
  flea fee 3%→5%).
- **Kappa/Collector rework risk:** community sources report Collector now
  requires LL4-all-traders + Fence 3.0 + level 40 + 4 named quests, replacing
  the ~257-task path — but the 1.1 snapshot still flags 257 `kappaRequired`
  tasks. Treat upstream kappa flags as **suspect until tarkov.dev reconciles**;
  wiki cross-validation (M1.4) should watch this specifically.

## 5. Decision guidance recorded

Quarantine is the permanent posture for unknown planes. Seasonal becomes a
real plane (`main-pvp-season` store, seasonal snapshot mode, planner support)
only when watchlist items land, and even then: separate store file, separate
world data, **no reconciliation with `main-regular`, ever**. A seasonal raid
ledger (capture-only evidence, no planning) is the natural first slice — the
identity is already observable; it must still never write into a GameMode
profile store.
