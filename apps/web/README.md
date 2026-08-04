# @tac/web — Tarkov AI Companion UI

React 19 + Vite 7 web app (CONTRACTS §6, SPEC.md M5.2–M5.5). Dark,
high-contrast, sized for second-monitor glance distance, and organized around
**Next → Raid Workspace → System**.

**Tier: T0.** The web app never touches the game, its files, or its process. It talks
only to the local service (`apps/service`, port 3141) over HTTP + WebSocket.

## Views

| View | What it shows |
|---|---|
| **Next Raids** (default) | Raid cards, task reasons, Plan Hit Rate, opt-in personal pace, evidence freshness, ranked alternatives, objective/loadout constraints, level projection, foresight, preparation, gates, and replan freshness. |
| **Raid Workspace** | During a raid: lifecycle, map, timer, run-through state, objectives, alerts, scav timer, and screenshot position. Between raids: latest-completed timeline, atomic review, Ledger quality/backlog/history/exports, survival, rhythm, economy, attribution, and playstyle. |
| **Goals** | Goal picker (Kappa / Lightkeeper / level N / custom tasks), explainable progression-derived raid ranking, Kappa/LK progress bars, pending foresight warnings, and the **story & ending tracker** (chapters, decision-point modals, ending probability grid). |
| **Raid Preparation** | Profile-scoped, raid-bound economy workspace: manual total/FIR ownership, actionable shortages, budget and replacement-loss receipts, readiness, keys/markers/equipment, feasible buy/trader/barter/craft/FIR actions, craft deadlines, provenance, and alternatives. TarkovTracker remains progress authority; Rat Scanner remains the reactive item scanner. |
| **Environment** | Settings diff vs curated profiles + apply button (409 "game running" handled inline — nothing is written while the game runs), NVIDIA advisor card, per-map FPS percentiles + regression badges, ammo tier lookup by caliber. |
| **Map** | Latest position + history from the T1 screenshot channel, tarkov.dev deep links per map. Empty state explains the screenshot keybind. |

An onboarding modal appears for untouched profiles (level 1, nothing completed):
quiz → `POST /api/state/manual`, TarkovTracker token import, and a historical log
backfill with a result summary.

## Run

```sh
corepack pnpm --filter @tac/web dev        # vite on 5173, proxies /api + /ws → localhost:3141
corepack pnpm --filter @tac/web build      # production build → dist/ (served by the service at /)
corepack pnpm --filter @tac/web test       # 167 pure-logic tests, node environment
corepack pnpm --filter @tac/web typecheck
```

Start `apps/service` first for live data; without it every view renders a
well-formed empty state (verified — the UI must never crash on a dead daemon).

## OBS Browser Source

Use `http://127.0.0.1:3141/overlay/raid` on Zoe. The route is transparent,
contains no navigation or private identifiers, and updates through the same
local state and WebSocket path as Raid Workspace and the compact Raid Panel.

Options: `layout=sidebar|lower-third`, `objectives=0|1`,
`runthrough=0|1`, and `idle=hide|show`.

**Windows auto-start:** the web app has no process of its own — it is static files
served by the service. Auto-starting the *service* (see `apps/service/README.md`,
Task Scheduler / `shell:startup`) makes the UI available at `http://localhost:3141`
on boot. The preferred daily-driver surface is the Electron app and its compact
Raid Panel; the browser remains useful for development and OBS Browser Sources.

## Architecture notes

- **Standalone build:** no workspace imports. API/WS response types are declared
  locally in `src/api/types.ts` from CONTRACTS §3/§5/§7; service-defined shapes are
  read through tolerant normalizers (`src/lib/normalize.ts`) that degrade to empty
  results instead of crashing on shape drift.
- **Pure logic is separated from React** and unit-tested in `test/`:
  `api/client.ts` (typed fetch + error mapping), `api/frames.ts` (WS frame router),
  `lib/planView.ts` (raid-card view-model incl. warning/prep merging),
  `lib/quartermasterView.ts` (grouping/totals/why-lines), `lib/story.ts`
  (chapter progress, ending outlook, decision warnings), `lib/maps.ts` (map key
  resolution + tarkov.dev deep links).
- **State:** one React context (`src/store.tsx`) over `useState` — no redux. Owns the
  API client, the reconnecting WS hook, cached responses, toasts, and client-local
  story progress (localStorage per profile until the service persists it).
- **No component libraries, no tailwind, no chart libs** — one plain stylesheet,
  inline SVG charts. Production bundle is approximately 120 kB gzip.

## Tests

`test/` covers the pure modules (client URL/error mapping, WS routing, raid
navigation and overlay options, planning, story, quartermaster, normalizers,
maps, and formatting). Node environment; no jsdom, network, or game files.
