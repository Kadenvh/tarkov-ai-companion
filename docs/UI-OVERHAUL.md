# UI overhaul: decision console, Raid Workspace, and broadcast surfaces

## Product boundary

The Companion is not a replacement for TarkovTracker, TarkovMonitor, tarkov.dev,
or OBS. It is the local decision and analysis layer that combines them.

| Need | Primary surface |
|---|---|
| Edit/check progression, imports, backups, teams | TarkovTracker |
| Automatic quest-progress writes | TarkovMonitor |
| Browse raw game data and maps | tarkov.dev |
| Plan, prioritize, explain, debrief, personalize | Companion |
| Compose and broadcast | OBS |

## Information architecture

The application now uses three modes:

1. **Next** — the recommended next raid, alternatives, goal impact, and required preparation.
2. **Raid Workspace** — live map/timer/objectives while deployed; latest-completed review, Ledger, progression deltas, patterns, and Coach debrief between raids.
3. **System** — source freshness, patch drift, profile/mode, integrations, diagnostics, and preferences.

Copilot remains a System destination in the current shell. Its service is
grounded in the same local state; a contextual drawer is optional future polish,
not a separate product mode.

Commodity task, item, hideout, map, and market browsing link to the upstream
owner instead of becoming top-level Companion views.

## Shared shell

- Persistent profile/mode, source freshness, connection, and patch-drift state.
- One primary action per mode.
- Progressive disclosure: summary first, evidence and receipts on expansion.
- Layout density profiles: `comfortable`, `compact`, and `broadcast`.
- Window state and monitor placement persisted by Electron.

## Raid Panel

The panel is a narrow native Electron window, not an injected game overlay.

Collapsed:

- map and elapsed time;
- highest-priority objective;
- run-through status;
- source/connection warning only when degraded.

Expanded:

- all objectives for the map;
- item/preparation reminders;
- optional screenshot position;
- session counters;
- quick outcome/capture actions.

The panel restores active raid state from SQLite after reload or restart.

Implemented:

- unified **Sync** action: pull new HERO log bytes, reconcile the read-only
  TarkovTracker projection, then refresh visible state;
- `Menu → Queued → Loading → In Raid → Review` lifecycle rail;
- output-stream raid-end detection for EFT 1.0.6.5;
- active-raid restoration after a Companion restart;
- inferred closure when EFT advances to a newer log session;
- automatic Raid → Review navigation only after an observed live transition.
- durable reconciliation receipts that survive a Companion restart;
- latest-raid outcome capture for survived, died, or unknown;
- review backlog that excludes incomplete captures while preserving them in a dedicated history filter;
- editable history with map/status/search filters;
- atomic outcome, intent, squad, loadout, loot, rating, objective, tag, and lesson capture;
- raid-start plan snapshots for expected-versus-actual objective review;
- capture-health diagnostics and portable CSV/JSON export;
- Review cards that answer “what changed?” and “what should I do next?”;
- direct Review → full-plan navigation.

The full application no longer duplicates the panel as a separate destination.
The same live component is embedded at the top of Raid Workspace during an
active raid and remains the body of the compact Electron Raid Panel. Between
raids, low-frequency alerts/scav controls are compressed behind one disclosure.

## OBS surface

**Status: parked.** The minimal private-safe route exists and is validated, but
OBS integration is not an active product priority. TarkovTracker already
provides strong streamer-facing surfaces; the Companion should earn its place
through decision support and analysis before receiving more broadcast work.

The dedicated `/overlay/raid` route provides:

- transparent background;
- fixed broadcast-safe dimensions;
- no navigation, controls, scrollbars, or private identifiers;
- sidebar and lower-third layouts;
- query parameters for layout and visible modules;
- WebSocket updates from the existing service.

OBS Browser Source is preferred over window capture because it is composable,
transparent, and independent of Electron window placement. The route remains
loopback-only by default.

Current URL contract:

```text
http://127.0.0.1:3141/overlay/raid
  ?layout=sidebar|lower-third
  &objectives=0|1
  &runthrough=0|1
  &idle=hide|show
```

Defaults: sidebar, objectives visible, run-through visible, idle hidden.

## Stream Deck surface

**Status: narrow control surface shipped 2026-08-02; OBS remains parked.** Live
raid pulse capture and the compact latest-raid Review proved the dynamic
feedback case. The first-party plugin consumes those existing contracts and
does not create a parallel Stream Deck product surface.

Shipped Companion actions:

- show full app, live Raid Panel, or latest Review;
- run one on-demand log Sync;
- show menu/in-raid state plus the latest pulse and sample count;
- record a timestamped 1–5 pulse while a raid is active.

Deliberately excluded: TarkovTracker writes, outcome shortcuts that bypass the
Review contract, OBS/scene control, automatic EFT input, and a second data
model. Future dynamic feedback must justify itself against the physical key
budget and the core between-raid loop.

## Data and privacy

- The normalized SQLite event ledger is the durable analysis record.
- TarkovTracker snapshots are observations, not duplicated editable state.
- OBS routes never expose API tokens, profile IDs, raw logs, or private account
  metadata.
- External writes remain explicit, scoped, and reversible.

## Delivery sequence

1. ✅ Consolidate navigation and shell around Next → Raid Workspace → System.
2. ✅ Keep live Raid operations as the reference compact/broadcast-responsive component and embed it in Raid Workspace only while active.
3. ✅ Build the session timeline and progression-delta Review surface.
4. ✅ Build the between-raid loop: reconcile TarkovTracker, show progression
   deltas with provenance, capture the raid outcome, and produce the next
   actionable raid.
5. ✅ Make preparation actionable: the existing Quartermaster engine now drives
   raid-bound buy/barter/craft/FIR lanes, deadlines, alternatives, and a durable
   profile-scoped readiness checklist. Required keys and consumable markers are
   derived directly from tarkov.dev objective metadata. Permitted weapons and
   the cheapest valid worn-equipment combination are included; weapon-mod build
   matrices remain a later compatibility-modeling pass.
6. ✅ Make the next raid objective-aware: each card identifies a primary
   mission, compatible progress, remaining objective counts, and whether the
   task is credibly completable or expected to span multiple raids. Displayed
   level gains exclude speculative completion of multi-raid tasks.
7. ✅ Persist Electron window/layout state and remove the superseded full-app
   Raid Operations destination after its unique functions moved into Raid
   Workspace and the compact panel.
8. ✅ Ship the narrow first-party Stream Deck control/status surface. OBS source
   controls remain parked.

## Acceptance criteria

- A new session reaches a useful recommendation in under five minutes.
- During a raid, the player can understand the panel in under two seconds.
- Between raids, required interaction remains under two minutes.
- Every recommendation can expand to provenance and reasoning.
- No progress must be maintained manually in both TarkovTracker and Companion.
- The same data model drives full app, compact panel, and OBS surfaces.
