# Workspace initialization and operating context

**Last verified:** 2026-08-03 on `Zoe`

This is the handoff document for humans and coding agents after the repository
moved from `C:\Users\Kaden\tarkov-ai-companion` on `HERO` to
`C:\tarkov-ai-companion` on `Zoe`.

## Initialize

From the repository root:

```powershell
corepack pnpm workspace:init
corepack pnpm workspace:check
```

Initialization is idempotent. It:

1. verifies the repository, Node, Corepack, Git, the pinned pnpm version, and
   workspace dependencies;
2. detects the local machine and the known Zoe/HERO log topology;
3. creates an ignored `.env.local` if one does not exist;
4. creates an ignored `data/local/config.json` if one does not exist; and
5. reports optional integrations without reading or printing credentials.

It never installs global tools, changes the mounted drive, writes to HERO, or
overwrites local configuration.

## Run on Zoe

Load the local environment into the current PowerShell process:

```powershell
Get-Content .env.local |
  Where-Object { $_ -and -not $_.StartsWith("#") } |
  ForEach-Object {
    $name, $value = $_ -split "=", 2
    Set-Item -Path "Env:$name" -Value $value
  }

corepack pnpm service
```

Run the agent in another terminal when AI features are needed:

```powershell
corepack pnpm --filter @tac/agent start
```

The service launcher loads `.env.local` before starting. The UI/service is
`http://localhost:3141`; the agent is loopback-only on 3142.
Use the UI's **Sync logs** action or `POST /api/sync`. On Zoe,
`TAC_NO_WATCH=1` is mandatory so `V:` is read only in an explicit burst.

## Machine and path model

| Concern | Portable source | Zoe value |
|---|---|---|
| Repository | local workspace | `C:\tarkov-ai-companion` |
| Mutable app data | `TAC_DATA_DIR` | `<repo>\data\local` in development |
| Static snapshots | `TAC_SNAPSHOT_DIR` | `<repo>\data\snapshots` |
| Story data | `TAC_STORY_DIR` | `<repo>\data\story` |
| Pinned progression overlay | `TAC_OVERLAY_DIR` | `<repo>\data\overlay` |
| HERO EFT logs | `TAC_LOGS_DIR` | `V:\Battlestate Games\Escape from Tarkov\Logs` |
| Continuous watch | `TAC_NO_WATCH` | `1` |
| TarkovMonitor app | external installation | `C:\TarkovMonitor` |

Use `corepack pnpm start:all` for normal source-tree startup on Zoe. It starts
`C:\TarkovMonitor\TarkovMonitor.exe` only when no TarkovMonitor process exists,
then runs `corepack pnpm app:dev` for the Companion desktop, service, and agent.
Use `app:dev` alone when TarkovMonitor is already managed separately or should
remain stopped during development.

The packaged Electron app uses `%APPDATA%\Tarkov AI Companion\data`, separate
from development state. Before first packaged use on Zoe, close the Companion
and run `corepack pnpm app:data:import`; it backs up any installed data and
copies the local profile configuration and closed SQLite databases without
printing tokens. This is a local migration step, never installer payload.

`corepack pnpm app:dist` produces an installer but does not replace the installed
application. For a clean, confidence-checked local update, run
`corepack pnpm app:refresh` (`app:install` is an alias). It validates the
workspace, runs typechecking and tests, removes only generated build outputs,
packages the current workspace, gracefully stops the desktop shell and its
supervised sidecars, silently installs, starts, and verifies the desktop,
service, and agent health endpoints. If graceful control is unavailable, its
fallback is restricted to executables under the install directory and known
source-run Companion entry points. It never stops TarkovMonitor or EFT. Profile
data under Electron's writable user-data directory is not installer payload and
is preserved.

Packaged builds default `TAC_NO_WATCH=1`, so mounting HERO's logs or recording
share cannot silently enable one-second SMB polling. `POST /api/sync` remains
the log-ingest path. A same-PC operator who deliberately wants continuous
watching must launch the package with an explicit `TAC_NO_WATCH=0` environment
override; this is not the supported Zoe topology.

## Dual-PC telemetry pairing

The experiment database is global at `<TAC_DATA_DIR>/telemetry/experiment.sqlite`;
it is not copied into, or switched with, a character profile. The dedicated
listener is disabled by default and opens only when all pairing values exist:

```text
TAC_TELEMETRY_TLS_KEY=<ZOE private-key path>
TAC_TELEMETRY_TLS_CERT=<ZOE certificate path>
TAC_TELEMETRY_TLS_CA=<private CA certificate path>
TAC_TELEMETRY_HERO_FINGERPRINT=<paired HERO client SHA-256 fingerprint>
TAC_TELEMETRY_PORT=7443
TAC_TELEMETRY_BIND=<reserved ZOE LAN address>
```

The installed app may instead persist the equivalent `telemetry` object in its
local `config.json` (`tlsKey`, `tlsCert`, `tlsCa`, `heroFingerprint`, `port`,
`bind`). Environment variables win. Generate a private pairing locally with
PowerShell 7 via `pwsh -NoProfile -File scripts/workspace/pair-telemetry.ps1`;
the script refuses to rotate existing material unless `-Force` is explicit.
It does not add firewall rules or copy the HERO private key.

Certificate creation/storage, the ZOE Private-profile firewall rule restricted
to HERO's reserved address, and Windows-service installation on HERO are manual
operations. Do not put private keys or thumbprints in tracked files. Partial
configuration fails closed; certificate errors never fall back to HTTP. HERO
must have no inbound listener or firewall exception.

Do not begin a decision-quality baseline until the BIOS/Realtek update choice
in `TARKOV_DUAL_PC_TELEMETRY_EXPERIMENT_SPEC.md` is explicitly resolved and a
configuration epoch is captured. The Companion does not make that choice or
apply BIOS, driver, NIC, Process Lasso, route, optimizer, router, or QoS changes.

Use **Settings & Perf → Perf → HERO experiment qualification** as the machine
handoff after HERO work. Record the installed BIOS/NIC versions and GameFirst
mode there; the values persist in the global experiment database and survive
profile changes and app restarts. `OBSERVE_ONLY` means all GameFirst shaping,
TCP, power-mode, and router controls are verified off and still requires an A/A
observer qualification. `MANAGED` is a labeled treatment, never a direct
baseline. The authoritative state and handoff history remain in the root
experiment specification; do not put certificates or tokens in either place.
Selecting `Updated + verified` without both exact version strings remains
blocked by design.

## Stream Deck development

The first-party plugin lives in `apps/streamdeck` and uses the official Elgato
SDK. It is linked on Zoe as a development junction, so a rebuild updates the
installed plugin without copying source into AppData:

```powershell
corepack pnpm streamdeck:install
corepack pnpm --filter @tac/streamdeck exec streamdeck restart com.vhtech.tac
```

`streamdeck:pack` validates and produces
`apps/streamdeck/com.vhtech.tac.streamDeckPlugin` for a normal install. The
generated bundle, PNG copies, and package are ignored. The Electron app must be
running because it owns the loopback control bridge on `127.0.0.1:3140`.

Available actions are Show Companion, Show Raid Panel, Review Latest Raid, Sync
Logs, Raid Status, and Raid Pulse 1–5. Raid Status refreshes every five seconds
and opens the panel when pressed. Pulse keys preserve the service's `409`
between-raids guard and show Stream Deck success/error feedback.

Elgato's MCP server is also configured on Zoe. It discovers app-exposed action
instances; it does not author or rewrite physical profiles. The Companion
plugin remains useful independently through physical keys. Existing profiles
must not be edited as raw `ProfilesV3` JSON.

No tracked code should contain the former `C:\Users\Kaden\...` repository path.
Runtime path resolution is already relative to `import.meta.url` and controlled
by `TAC_*` overrides. Installed Electron builds inject their own resource and
user-data paths; see the packaging notes in project history and
`apps/desktop/src/main.ts`.

## Authority model

The system has multiple sources, but each fact needs one clear authority:

| Fact | Primary authority | Companion role |
|---|---|---|
| Tasks/items/maps/crafts/barters/prices | tarkov.dev | cache, normalize, snapshot, diff |
| Manual/shared player progress | TarkovTracker.org | read and reconcile locally |
| Quest events observed from EFT logs | TarkovMonitor → TarkovTracker | consume resulting progress; optionally ingest logs for debrief detail |
| Local planning state and user goals | Companion SQLite | own |
| Recommendations, batching, foresight | Companion | own and explain |
| Story evidence absent upstream | curated dataset + wiki evidence | own with provenance |

This is intentionally not “TarkovTracker as the database.” Its public API does
not expose every state dimension the planner needs, and remote availability
must not prevent local planning. It is the canonical interoperable progress
plane and correction UI; the Companion keeps a local projection with source,
freshness, and reconciliation metadata.

## Source checkouts versus runtime dependencies

Upstream source checkouts do not live at repository root. Inspect them through
GitHub or a disposable checkout when implementation archaeology is needed.
They are not part of the build. `C:\TarkovMonitor` is the runnable application
distribution. Never copy upstream implementation wholesale; preserve license
attribution and implement against documented behavior/API contracts.

## Repository root inventory

The maintained root is intentionally small:

- `apps/` — desktop, service, web, agent, and monitor applications.
- `packages/` — reusable domain packages.
- `data/` — committed snapshots/story facts plus ignored local state.
- `docs/` — architecture, operations, specs, strategy history, and research.
- `scripts/` — workspace initialization and validation.
- `.github/` — CI.

`node_modules/`, application `dist/` folders, upstream source clones, and
tool-specific role-prompt collections are generated or disposable and do not
belong to the durable project model.

## First commands after initialization

```powershell
corepack pnpm workspace:check
corepack pnpm typecheck
corepack pnpm test
```

Network-dependent snapshot/source checks should be deliberate. Do not burn
TarkovTracker quota during ordinary unit tests.

## Patch snapshot promotion

World-data updates use a staged promotion so merely fetching upstream data
cannot change the running planner:

```powershell
corepack pnpm snapshot <eft-version>
corepack pnpm --filter @tac/data-core diff <old-version> <new-version> --mode regular
corepack pnpm --filter @tac/data-core diff <old-version> <new-version> --mode pve
corepack pnpm snapshot:activate <eft-version>
# To promote only an independently validated Seasonal world:
corepack pnpm snapshot:activate <eft-version> --mode pvp-season
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build:web
```

`snapshot` writes an immutable directory but leaves the runtime unchanged.
`snapshot:activate` validates Regular and PvE before updating
`data/snapshots/ACTIVE`. With `--mode`, it validates and updates only
`data/snapshots/ACTIVE.<mode>`. Restart the service after promotion and confirm
`GET /api/health` reports the selected `snapshotVersion`.

KORD BREACH Seasonal Character data remains separate from `regular` and `pve`.
Use the `main-pvp-season` profile and only an `SZN_` token for its read-only
progress import; never reuse a Regular token or snapshot as a fallback.

## Known local caveats

- Plain `pnpm` was not on Zoe's PATH on 2026-07-30. `corepack pnpm` resolves the
  repository's pinned `pnpm@10.34.5` and is the supported command.
- The copied `node_modules` contained HERO-era links and was rebuilt on Zoe on
  2026-07-30. The check script validates a representative workspace link. On a
  future move, run `corepack pnpm install --frozen-lockfile` when dependency
  validation fails.
- The mounted `V:` drive is a machine convention, not a product default. A
  different clone should set its own `TAC_LOGS_DIR`.
- Tokens live only in ignored config/environment storage. Initialization never
  solicits, migrates, or displays them.
