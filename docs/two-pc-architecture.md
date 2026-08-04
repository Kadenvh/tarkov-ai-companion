# Zoe + HERO runtime architecture

This is the canonical operating model for Kaden's two-PC setup.

## Roles

| System | Responsibility |
|---|---|
| HERO | Runs Escape from Tarkov and exposes its EFT logs read-only over the mounted `V:` drive |
| Zoe | Runs TarkovMonitor, Tarkov AI Companion, OBS, Stream Deck, local AI, and the second-monitor UI |
| TarkovMonitor | Continuously interprets EFT logs and owns progression writes to TarkovTracker |
| TarkovTracker | Authoritative current progression, manual correction, backup/import, team, and profile surface |
| tarkov.dev | Authoritative world data: tasks, items, traders, crafts, barters, maps, and market data |
| Companion | Reads upstream state, captures supplemental evidence, plans, explains, analyzes, and presents |

## Proven live flow

```text
HERO EFT
  └─ writes logs
       └─ V:\Battlestate Games\Escape from Tarkov\Logs
            ├─ TarkovMonitor on Zoe
            │    └─ writes observed progress → TarkovTracker
            └─ Companion on Zoe
                 ├─ normalized append-only event ledger
                 ├─ raid/session analytics
                 └─ live second-monitor Raid Panel

TarkovTracker ── read/reconcile ──┐
tarkov.dev ───── world data ──────┼─ Companion planner + Coach
local evidence ─ raid details ────┘
```

Validated on 2026-08-01:

- TarkovMonitor 1.13.3 reads the mounted `V:` log directory.
- TarkovMonitor is the only TarkovTracker write owner.
- Companion reads the mounted logs through cursor-based **Sync** in Zoe's
  current `TAC_NO_WATCH=1` configuration.
- Companion reconciles TarkovTracker on a schedule and on demand without writing.
- Live Woods raids were detected through create → confirm → start → end.
- Active lifecycle state survives a Companion restart; a newer EFT session
  safely closes an older persisted raid.
- Normalized events persist in the per-profile SQLite `event_log`.

## Operating rules

1. Never run a Companion process on HERO.
2. Never give Companion ownership of TarkovTracker writes while TarkovMonitor owns them.
3. Treat the `V:` mount as read-only.
4. Keep one local per-profile SQLite projection for planning and evidence.
5. Degrade safely when `V:` or an upstream service is unavailable.
6. Flag snapshot drift before presenting patch-sensitive recommendations.
7. Keep the service loopback-only unless a specific LAN integration is authenticated.

## Runtime modes

### Electron daily-driver mode

The Electron application supervises the service and agent, reconciles
TarkovTracker, and exposes:

- the full application;
- the compact always-on-top Raid Panel;
- a tray menu for window and service lifecycle.

This is the current preferred surface. Its unified **Sync** action reads new
`V:` log bytes and refreshes the full projection.

### On-demand ingestion mode

`corepack pnpm service` loads `.env.local`, where `TAC_NO_WATCH=1` keeps continuous
watching off. `POST /api/sync` performs one cursor-based pull. This mode is for
diagnostics and is also the current ingestion behavior inside Zoe's Electron
daily driver. Continuous watching remains available when `TAC_NO_WATCH` is
disabled.

## OBS and Stream Deck

OBS and Stream Deck run on Zoe, so integrations stay local:

- OBS Browser Source consumes `http://127.0.0.1:3141/overlay/raid`.
- The first-party Companion Stream Deck plugin invokes the loopback-only
  Electron control bridge on `127.0.0.1:3140`. It can show the app, Raid Panel,
  or latest Review; Sync logs; display live raid/pulse status; and append an
  explicit 1–5 pulse during an active raid.
- Stream Deck's existing Elgato OBS integration continues to own scene/source
  visibility. The Companion plugin does not control OBS.

OBS remains parked. The Stream Deck slice is complete as a thin input/status
adapter over already-proven Companion state; it is not a new product workstream.
The existing overlay remains a validated optional surface.

See [UI-OVERHAUL.md](UI-OVERHAUL.md) for the product surfaces and integration
sequence.
