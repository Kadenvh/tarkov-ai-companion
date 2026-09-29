# @tac/data-core

The world model (SPEC module **M1**). Ingests json.tarkov.dev, snapshots it per patch, parses the EFT wiki, curates the story dataset, and builds the task dependency graph everything else plans against.

## Commands

```bash
corepack pnpm snapshot            # pull all endpoints (regular+pve, en strings) into data/snapshots/<version>/
corepack pnpm snapshot 1.1.0.0    # stage an explicit version (does not activate it)
corepack pnpm --filter @tac/data-core diff <old> <new> --mode regular
corepack pnpm snapshot:activate <version> # validate both modes and update ACTIVE
corepack pnpm overlay:pin                 # fetch and hash-check the immutable overlay pin
corepack pnpm knowledge:audit             # task/graph/story join readiness receipt
corepack pnpm wiki:story-audit            # live revision-pinned Wiki discrepancy report
corepack pnpm wiki:task-audit --seasonal  # live Seasonal task/Wiki evidence receipt
corepack pnpm --filter @tac/data-core knowledge:audit --pvp # explicit regular PvP
corepack pnpm --filter @tac/data-core knowledge:audit --pve
corepack pnpm test                # invariants + parsers (requires a snapshot on disk)
```

## Layout

- `src/api.ts` — json.tarkov.dev client (retry, UA). GraphQL API is frozen upstream; JSON API is primary.
- `src/cli/snapshot.ts` — inert per-patch snapshot staging (gzipped JSON + manifest).
- `src/cli/activate-snapshot.ts` — both-mode invariant gate and explicit promotion.
- `src/snapshot.ts` — `ACTIVE`-selected loader + `_en` string-table resolution (`tr()`).
- `src/tasks.ts` — zod schemas for the tasks payload (verified against 1.1 live data).
- `src/graph.ts` — task graph: progression edges, branch-only unlocks (`failed` prereqs), fail/exclusivity sets, structural validation.
- `src/progression-links.ts` — evidence-backed story-chapter → trader-task unlock edges and grouped OR semantics; never identity-matches names.
- `src/overlay.ts` — validates the immutable overlay artifact; applies shared → mode → English-locale task patches; merges prestige; exposes story/seasonal data; receipts every affected task field.
- `src/knowledge-audit.ts` — deterministic coverage and integrity receipt. Dangling/cyclic task graphs and incomplete canonical story bindings block goal-planning readiness.
- `src/market.ts` — market loaders for the Quartermaster (M3.5): items with flea prices + per-item flea level gates + rouble-normalized trader offers, barters, crafts (tool inputs flagged), trader loyalty ladders, hideout stations. Lenient zod: bad rows are skipped into `Market.issues`, never fatal. `loyaltyLevelFor()` derives a player's LL from level+rep (ignores `requiredCommerce` — not log-observable, so it's an upper bound).
- `src/wiki/infobox.ts` — `Infobox quest` wikitext parser (CC BY-NC-SA 3.0 — attribution required, non-commercial only when republishing wiki content).
- `src/wiki/story-audit.ts` — MediaWiki revision/objective comparison for all ten story chapters plus ending, prestige, and Network Provider assertions.
- `src/story/evidence.ts` — reviewed, revision-pinned Wiki evidence and narrow canonical corrections; unverified chapters remain planner blockers.
- `src/story/schema.ts` — story schema with canonical story-quest/objective ownership, chapter requirements, branch exclusivity, ending assignments, and unlocks. The legacy decisions/endings are retained while overlay chapters supply current objectives.

## Data facts worth remembering (audited 2026-09-01 UTC)

- Payload shape: `{data: {tasks: {<id>: Task}}}`; names are translation keys (`"<id> name"`) resolved via `/{mode}/tasks_en` string tables.
- Raw regular: 510 tasks. Reconciled regular: 480 active tasks after 32 disabled rows are filtered and 2 prestige tasks added. Overlay 1.80 patches 193 tasks and receipts 37 stale requirement edges that targeted disabled tasks.
- Overlay 1.80 plus the pinned Wiki correction plane supplies 10 chapters, 119 distinct story quests, and 489 canonical story objectives: 344 sub-quest-backed and 145 revision-pinned `The Ticket` objectives. The story payload is byte-for-byte unchanged from overlay 1.66, so the revision-pinned corrections remain applicable. Story quests deliberately remain separate from ordinary trader tasks. Two explicit chapter unlock edges—Batya or The Ticket → Network Provider - Part 1—resolve as one audited OR gate in both modes.
- Prestige has 6 levels and 51 conditions in overlay 1.80. Regular resolves every task reference. PvE and Seasonal use the documented regular-data fallback and remain blocked by mode-absent task references—never silently copied or ignored.
- Regular/PvE default to active snapshot `1.1.0.0.46624`; Seasonal independently uses validated `pvp-season` snapshot `1.1.0.1.46911`, matching the installed client. Its 461 reconciled task rows and 1,355 objectives are not the same denominator as TarkovTracker's player-relevant task count, which also applies faction, edition, failure, prestige, and validity filters. Ordinary-task and Storyline goal planning pass; Seasonal Prestige planning is blocked by three regular-fallback task references absent from the Seasonal graph.
- A Wiki link or non-empty objective description proves presence, not correctness. The proof-backed overlay corrects tarkov.dev; the Wiki remains validation and gap evidence.
- The 2026-09-01 UTC Seasonal ordinary-task Wiki audit covers all 461 tasks and 1,355 objectives. It matches 1,204 objectives (88.9%) and deliberately reports 324 blockers rather than overwriting canonical data: most are expected Regular-Wiki versus Seasonal disagreements (`kappaRequired`, `previous`, and `leadsTo`). This is an evidence receipt, not a claim that the Wiki is Seasonal-authoritative.
- The 2026-08-17 live Wiki audit verifies 10/10 chapters with one-to-one matching and separate canonical/Wiki coverage. The Ticket is exact at 145/145 objectives and zero optionality disagreements. Tour's PMC-dogtag and Falling Skies' SUV-details objectives are pinned optional; Boreas' engine-room objective is pinned required. Regular task, ending, and prestige compilation pass; PvE prestige still has four missing task references.
- `taskRequirements[].status` semantics: `["complete"]` hard prereq · `["complete","failed"]` resolved-either-way · `["failed"]` branch-only unlock · `["active"]` parallel availability.
- Market data changes by patch. Flea gate = max(global `fleaMarket.minPlayerLevel`, per-item `minLevelForFlea`); trader offers live on items as `buyFromTrader`/`sellToTrader` (JSON API naming — NOT GraphQL's `buyFor`/`sellFor`) with `priceRUB` normalizing USD/EUR traders. KORD removed trader commerce requirements upstream; loaders retain the field but do not treat historical thresholds as current truth.

## Invariant tests as patch tripwire

`test/graph.invariants.test.ts` pins counts and known branch structures to an explicit snapshot. When a patch reshuffles tasks, stage it, diff both modes, update justified expectations, run the full validation gate, and only then use `snapshot:activate`. Downloading never changes the running plan.
