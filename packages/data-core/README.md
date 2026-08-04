# @tac/data-core

The world model (SPEC module **M1**). Ingests json.tarkov.dev, snapshots it per patch, parses the EFT wiki, curates the story dataset, and builds the task dependency graph everything else plans against.

## Commands

```bash
corepack pnpm snapshot            # pull all endpoints (regular+pve, en strings) into data/snapshots/<version>/
corepack pnpm snapshot 1.1.0.0    # stage an explicit version (does not activate it)
corepack pnpm --filter @tac/data-core diff <old> <new> --mode regular
corepack pnpm snapshot:activate <version> # validate both modes and update ACTIVE
corepack pnpm test                # invariants + parsers (requires a snapshot on disk)
```

## Layout

- `src/api.ts` — json.tarkov.dev client (retry, UA). GraphQL API is frozen upstream; JSON API is primary.
- `src/cli/snapshot.ts` — inert per-patch snapshot staging (gzipped JSON + manifest).
- `src/cli/activate-snapshot.ts` — both-mode invariant gate and explicit promotion.
- `src/snapshot.ts` — `ACTIVE`-selected loader + `_en` string-table resolution (`tr()`).
- `src/tasks.ts` — zod schemas for the tasks payload (verified against 1.1 live data).
- `src/graph.ts` — task graph: progression edges, branch-only unlocks (`failed` prereqs), fail/exclusivity sets, structural validation.
- `src/market.ts` — market loaders for the Quartermaster (M3.5): items with flea prices + per-item flea level gates + rouble-normalized trader offers, barters, crafts (tool inputs flagged), trader loyalty ladders, hideout stations. Lenient zod: bad rows are skipped into `Market.issues`, never fatal. `loyaltyLevelFor()` derives a player's LL from level+rep (ignores `requiredCommerce` — not log-observable, so it's an upper bound).
- `src/wiki/infobox.ts` — `Infobox quest` wikitext parser (CC BY-NC-SA 3.0 — attribution required, non-commercial only when republishing wiki content).
- `src/story/schema.ts` — schema for `data/story/story.json` (10 chapters, 4 decisions, 4 endings; tarkov.dev has zero story coverage — this dataset is ours).

## Data facts worth remembering (verified 2026-08-03, v1.1.0.0.46624)

- Payload shape: `{data: {tasks: {<id>: Task}}}`; names are translation keys (`"<id> name"`) resolved via `/{mode}/tasks_en` string tables.
- Regular: 510 tasks · 257 kappaRequired · 7 lightkeeperRequired · graph acyclic. Counts are versioned evidence, not permanent contracts; `experience` can be `null` (PvE).
- `taskRequirements[].status` semantics: `["complete"]` hard prereq · `["complete","failed"]` resolved-either-way · `["failed"]` branch-only unlock · `["active"]` parallel availability.
- Market data changes by patch. Flea gate = max(global `fleaMarket.minPlayerLevel`, per-item `minLevelForFlea`); trader offers live on items as `buyFromTrader`/`sellToTrader` (JSON API naming — NOT GraphQL's `buyFor`/`sellFor`) with `priceRUB` normalizing USD/EUR traders. KORD removed trader commerce requirements upstream; loaders retain the field but do not treat historical thresholds as current truth.

## Invariant tests as patch tripwire

`test/graph.invariants.test.ts` pins counts and known branch structures to an explicit snapshot. When a patch reshuffles tasks, stage it, diff both modes, update justified expectations, run the full validation gate, and only then use `snapshot:activate`. Downloading never changes the running plan.
