# Tarkov AI Companion workspace

Start every development session with:

```powershell
corepack pnpm workspace:check
```

On a fresh checkout or a newly moved workspace, run:

```powershell
corepack pnpm workspace:init
```

The durable project orientation is in `docs/WORKSPACE.md`.

## Documentation authority

Read and update documentation in this order:

1. `VISION.md` — durable purpose and audience.
2. `NORTH-STAR.md` — product decisions, metrics, and hard non-goals.
3. `SPEC.md` — current build contract and forward backlog.
4. `docs/spec/CONTRACTS.md` — binding cross-package interfaces.
5. `docs/DESIGN.md` — current architecture and tradeoffs.
6. `docs/WORKSPACE.md` and `docs/two-pc-architecture.md` — developer and
   deployment operations.
7. `docs/spec/SPEC-*.md` — implementation-unit records.
8. `docs/research/` and `docs/strategy/` — dated evidence and decision history,
   not current backlog.

Do not create another master roadmap. Put product decisions in `NORTH-STAR.md`,
forward work in `SPEC.md`, interface changes in `CONTRACTS.md`, and operational
changes in the workspace/runtime documents.

## Current deployment topology

- `Zoe` (streaming PC) owns this repository, the Companion service/UI/DB/AI,
  OBS, and Stream Deck.
- `HERO` (gaming PC) owns EFT. Its `C:\` drive is mounted on Zoe as `V:\`.
- The verified log source on Zoe is
  `V:\Battlestate Games\Escape from Tarkov\Logs`.
- The current TarkovMonitor distribution is installed separately at
  `C:\TarkovMonitor`. Upstream source is inspected from GitHub or a temporary
  checkout and is never kept at repository root.
- Keep exactly one TarkovMonitor instance writing to a TarkovTracker account.
  The Companion is read-mostly and must not contend for TarkovTracker writes.

## Product boundary

Use upstream services as the baseline:

- TarkovTracker.org: authoritative user-entered/shared progression and the
  existing manual correction UI.
- TarkovMonitor: HERO-log observation and TarkovTracker write owner.
- tarkov.dev/json.tarkov.dev: canonical world data, IDs, maps, market, crafts,
  barters, and task graph inputs.
- This project: personalized planning, route/batch optimization, foresight,
  debrief/insights, source reconciliation, and grounded AI orchestration.

Do not rebuild upstream checklist, item database, map, or basic tracker
surfaces unless they are necessary to deliver a differentiated planning
workflow. Preserve the hard safety boundary: no injection, process-memory
reading, packet interception, input automation, or BattlEye interaction.

## Development rules

- Use `corepack pnpm`, not an assumed global `pnpm`; the repository is pinned to
  pnpm 10.34.5.
- Machine-specific values belong in `.env.local` or ignored
  `data/local/config.json`, never tracked source.
- On Zoe, use `TAC_NO_WATCH=1` and on-demand `POST /api/sync`; do not introduce
  continuous SMB polling.
- Treat tokens as secrets. Never print or commit TarkovTracker/API tokens.
- Preserve unrelated user changes.
- `AGENTS.md` is the shared AI workspace contract. Tool-specific configuration
  may coexist, but do not duplicate generic role prompts under `.claude/` or
  `.agents/`; create a Codex skill only for repeatable, project-specific
  workflows that cannot be expressed concisely here.
