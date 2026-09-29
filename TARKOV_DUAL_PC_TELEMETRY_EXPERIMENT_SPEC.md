# Tarkov Dual-PC Telemetry and Network Experiment Specification

**Version:** 1.1 active implementation contract  
**Date:** 2026-09-01  
**Systems:** HERO (gaming/source PC), ZOE (AI companion/collector PC)  
**Audience:** Tarkov AI Companion developer  
**Status:** ZOE foundation implemented; HERO rebooted after BIOS update; exact installed versions and pairing remain pending

## Implementation bridge: ZOE ↔ HERO

This file is both the binding experiment specification and the handoff ledger
between ZOE-side Companion work and HERO-side machine work. Update this section
whenever an implemented contract, machine configuration, pairing value, or
experiment gate changes. Never place certificate private keys, API tokens,
public IP addresses, or player identifiers here.

### Current handoff state

| Workstream | Owner | State | Handoff / next evidence |
|---|---|---|---|
| BIOS 1401 → 2402 | HERO / Kaden | **INSTALLED / REBOOTED** | BIOS 2402 recorded; restored-settings/stability evidence belongs to configuration epoch 1 |
| Realtek LAN driver | HERO / Kaden | **RECORDED** | Installed version `1126.21.901.2024`; retain link speed, MTU, route, and error/discard evidence with epoch 1 |
| Reserved LAN addresses | Both | **RECORDED** | HERO `192.168.1.205`; ZOE `192.168.1.108`; `/24` LAN, gateway `192.168.1.1` |
| Global experiment WAL store | ZOE | **IMPLEMENTED** | `telemetry/experiment.sqlite`; cross-profile and null-preserving |
| Strict telemetry envelope | ZOE | **IMPLEMENTED** | Schema v1, QPC/UTC fields, contiguous sequence, privacy-key rejection, 64 KiB request ceiling |
| Durable idempotent ingest | ZOE | **IMPLEMENTED** | Exact retries acknowledged; conflicting sequence content rejected |
| Dedicated paired mTLS listener | ZOE | **IMPLEMENTED / DISABLED** | Opens on 7443 only after key, cert, CA, and pinned HERO fingerprint are all configured |
| ZOE 1 Hz self-observer | ZOE | **IMPLEMENTED / GATED** | Starts with paired experiment ingest; unavailable counters remain `NULL` |
| Manual experiment setup/readiness | ZOE | **IMPLEMENTED** | Performance UI persists baseline gate, BIOS/NIC versions, GameFirst mode, and notes; blockers are computed server-side |
| HERO native collector | HERO-agent work | **NOT IMPLEMENTED** | Select/pin native toolchain, then implement Milestone 1 against schema v1 |
| PresentMon pin and PID/swapchain collector | HERO-agent work | **NOT IMPLEMENTED** | Record chosen PresentMon version and redacted rollover fixtures |
| Pairing certificates | ZOE | **GENERATED / CONFIGURED** | Private CA and ZOE/HERO leaf material stored under installed app data; HERO bundle not yet transferred |
| ZOE mTLS listener | ZOE | **RUNNING / LOCAL-LAN BIND** | Bound to `192.168.1.108:7443`; client CA validation and pinned HERO fingerprint required |
| ZOE firewall rule | ZOE / Kaden | **IMPLEMENTED / VERIFIED** | Enabled inbound Private TCP 7443; local `192.168.1.108`, remote `192.168.1.205`, bundled runtime executable only |
| HERO native collector slice 1 | ZOE | **IMPLEMENTED / STAGED** | Self-contained .NET 10 x64; host/Tarkov/NIC/health sampling, bounded spool, clock exchange, pinned outbound mTLS |
| HERO collector transfer/install | HERO + ZOE / Kaden | **BLOCKED ON READ-ONLY SMB HANDOFF** | `\\192.168.1.205\c` is readable from ZOE but denies writes to ProgramData and Kaden Downloads; staged bundle remains on ZOE |
| Configuration epoch 1 | Both | **BLOCKED ON PAIRING** | Exact BIOS/NIC versions recorded; capture after paired transport and collector health pass |
| GameFirst | HERO / Kaden | **DORMANT / OFF** | Keep off for the direct baseline; no observer qualification is required while dormant |
| Process Lasso | Both | **DEFAULT + PROBALANCE ONLY** | No per-app affinity, priority, CPU Set, performance-mode, watchdog, or limiter rules reported |
| GameFirst evidence adapter | Both | **RECONSIDERED / DEFERRED** | Passive coverage can be qualified later as `OBSERVE_ONLY`; it is not needed for the direct baseline |
| Epoch `HERO_BASELINE_GF_OFF_ZOE_QUIET_DESKFLOW_ON` | ZOE | **ARMED / QUIET** | Only established ZOE→HERO TCP is Deskflow to 24800; no SMB/445, Companion listener, telemetry, NDI, or OBS remote connection |

### Bridge update log

- **2026-09-01:** ZOE implemented the global WAL store, strict shared schema,
  idempotent ingest, four-timestamp exchange endpoint, fail-closed mTLS listener,
  conditional ZOE observer, tests, and Performance UI status. Port 7443 remains
  closed until pairing is complete.
- **2026-09-01:** Kaden began BIOS and Realtek LAN updates. Baseline capture
  remains paused, but software implementation continues.
- **2026-09-01:** GameFirst changed from blanket exclusion to a qualified
  evidence/treatment model. ASUS documents useful passive application/group
  throughput, network-status, gateway/interface, server-location, and ping
  views, alongside active priority, bandwidth, TCP, power-profile, and router
  Game Boost controls. These planes must be recorded separately.
- **2026-09-01:** ZOE added a durable manual handoff editor and readiness gate
  to the Performance tab. The current setup is recorded as updates in progress
  and GameFirst unverified; this metadata workflow cannot modify HERO.
- **2026-09-01:** Kaden reported HERO rebooted after the BIOS installation,
  drivers already current, GameFirst off, and Process Lasso at defaults with
  only ProBalance enabled on both HERO and ZOE. ZOE advanced the update gate,
  records GameFirst as `DORMANT`, and requires exact BIOS/NIC version strings
  before configuration epoch 1 can qualify.
- **2026-09-01:** Exact HERO values recorded: BIOS `2402`, Realtek driver
  `1126.21.901.2024`, reserved IPv4 `192.168.1.205`. ZOE's active Ethernet is
  `192.168.1.108`. The only remaining server-side readiness blocker is mTLS
  pairing; no certificate secrets are stored in this specification.
- **2026-09-01:** ZOE generated a private CA plus IP-bound ZOE server and HERO
  client certificates in ignored installed-app data. The Companion config now
  supports persisted packaged mTLS paths. The HERO private-key bundle remains
  local to ZOE until the collector installation step; no firewall rule exists
  yet.
- **2026-09-01:** The packaged Companion loaded the persisted pairing and opened
  the pinned mTLS listener on `192.168.1.108:7443`. ZOE self-observer records
  are flowing, but readiness now checks specifically for host `hero`, preventing
  ZOE's own records from satisfying the gate. Firewall creation remains pending
  explicit approval; no inbound rule was added.
- **2026-09-01:** Kaden explicitly approved the exact restricted ZOE firewall
  rule. Windows elevation was canceled at the UAC boundary, so the idempotent
  setup script remains ready but the rule was not created.
- **2026-09-01:** Kaden ran the elevated setup locally. ZOE verified every rule
  constraint: enabled, inbound, allow, Private, TCP 7443, ZOE `.108`, HERO
  `.205`, and the installed Companion runtime only.
- **2026-09-01:** ZOE implemented and self-tested HERO collector slice 1 as a
  dependency-free, self-contained Windows x64 executable. It preserves nulls,
  uses contiguous durable sequences and a 256 MiB spool, sends only outbound
  pinned mTLS, and installs as a delayed `LOCAL SERVICE` startup task. The
  package is staged on ZOE; HERO installation is still pending.
- **2026-09-01:** ZOE resolved `V:` to the durable HERO share
  `\\192.168.1.205\c` and verified it is readable. Both the administrative
  target and `Users\Kaden\Downloads` reject writes under the current SMB
  identity. No certificate file was transferred and no share permission was
  changed.
- **2026-09-02:** ZOE entered epoch
  `HERO_BASELINE_GF_OFF_ZOE_QUIET_DESKFLOW_ON`. Pre-state and verified quiet
  state are stored under ignored `data/local/telemetry/epochs/<epoch>/`.
  Installed Companion/TarkovMonitor were already stopped; ZOE stopped the web
  Vite chain and TAC Stream Deck plugin only, disabled the plugin by reversible
  rename, recorded and removed persistent `V:` (`\\192.168.1.205\c`), and
  restarted Explorer to release its hidden SMB handle. OBS remains running for
  physical capture with no HERO connection. Deskflow service/config/processes
  were untouched and its port-24800 session is the sole established HERO TCP
  connection. An exact pre-state restoration script is stored with the epoch.

## Executive direction

Build a low-overhead observer on HERO that measures locally and pushes small, pre-aggregated batches to ZOE. ZOE stores, analyzes, and displays the data. ZOE must not continuously poll HERO through WMI, PowerShell remoting, SMB, remote performance counters, or a remote desktop session during gameplay.

The harness must answer four different questions without blending them into one synthetic score:

1. Does the monitoring system itself affect HERO?
2. Does ZOE or another device create shared-WAN queueing for HERO?
3. Is a Tarkov problem local rendering/compute, local networking, ISP/BSG routing, or the selected BSG server?
4. Does GearUP or ExitLag improve real Tarkov outcomes compared with direct routing?

The route optimizer's own ping display is diagnostic metadata only. It is never the controlling measurement.

## 1. Scope and non-goals

### In scope

- Synchronized HERO and ZOE telemetry
- Tarkov process, game-run, and raid lifecycle detection
- Per-frame presentation metrics using PresentMon/ETW
- One-second host, process, GPU, memory, disk, and NIC measurements
- Low-rate LAN and neutral Internet control probes
- Structured parsing of Tarkov network-session summaries
- Reproducible direct/GearUP/ExitLag comparisons
- Controlled, manually initiated dual-PC loaded-latency tests
- Configuration epochs so updates are not silently pooled
- Privacy-safe endpoint matching
- Data-quality and observer-overhead reporting

### Explicit non-goals for v1

- No DLL injection, process-memory reading, game automation, or packet-payload capture
- No automatic Process Lasso, power-plan, BIOS, driver, NIC, router, QoS, DNS, route, or affinity changes
- No general remote shell or inbound management port on HERO
- No automatic speed/load test during a live raid
- No automatic activation of GearUP, ExitLag, GameFirst, VPNs, or Tailscale exit nodes
- No claim that public ICMP probes measure the BSG game path
- No single opaque "performance" or "network health" score

## 2. Current HERO baseline and pre-baseline gate

The original audit and current user-confirmed handoff establish:

- Tailscale is absent from installed applications, adapters, services, drivers, bindings, and routes. Two inert data folders remain; they have no live effect.
- ASUS GameFirst 6.2.15.0 and a 1.7.3 component are installed, but no GameFirst/cFos process, service, driver, task, or Ethernet binding is active. Treat it as **installed but dormant**.
- Armoury Crate 6.5.7.0 and ASUS DriverHub 1.0.7.1 are installed. DriverHub's scheduled task is active.
- HERO was a ROG CROSSHAIR X870E HERO on BIOS **1401** and is now rebooted on BIOS **2402**.
- The installed AMD chipset package, 8.03.25.247, matches ASUS's current listing.
- The active Realtek 5GbE NIC is on driver **1126.21.901.2024**, confirmed after reboot. This exact installed value is the epoch evidence; an updater's “current” label is not substituted for it.
- The NIC negotiates 1 Gbps, has MTU 1500, and has zero observed packet errors/discards. Its latency-oriented settings survived reboot.
- Ethernet is the only IPv4 default route, through 192.168.1.1. No VPN/tunnel owns a default route.
- Process Lasso 18.2.3.42 is active on Windows Balanced. ProBalance is enabled, but there are no affinity, CPU Set, priority, I/O, GPU, watchdog, CPU-limiter, or performance-mode rules.

Official package references:

- [ROG CROSSHAIR X870E HERO BIOS and firmware](https://rog.asus.com/us/motherboards/rog-crosshair/rog-crosshair-x870e-hero/helpdesk_bios/)
- [ROG CROSSHAIR X870E HERO drivers](https://www.asus.com/us/supportonly/rog%20crosshair%20x870e%20hero/helpdesk_download/)

### Required configuration freeze

The update choice and exact version evidence are resolved. Configuration epoch
1 begins only after paired transport, restored BIOS settings, link/route state,
basic stability evidence, and collector health are recorded. Later changes
create a new epoch and cannot be pooled.

Armoury Crate and DriverHub do not prove that every BIOS, firmware, or driver package is current. During an experiment block, updates must be completed before testing or deferred until the block ends. The harness should record updater activity and flag a raid if an updater starts during it.

GameFirst does not need to be uninstalled. Its operational state is explicit:

- `DORMANT`: installed, with no active process/service/driver policy or router boost.
- `OBSERVE_ONLY`: its monitoring UI/service is active, but application priorities,
  bandwidth controls, foreground acceleration, TCP acceleration/Nagle changes,
  automatic performance-mode changes, and router Game Boost are verified off.
- `MANAGED`: any GameFirst priority, rate-limit, TCP, performance-mode, or router
  acceleration control is active.

`OBSERVE_ONLY` is not automatically equivalent to `DIRECT`. First qualify it in
an A/A block against the minimal reference collector and verify that route,
adapter/binding state, frame guardrails, and observer budgets remain unchanged.
After qualification it may be retained as a declared evidence source. `MANAGED`
is a treatment condition and is never pooled into `DIRECT`, GearUP, or ExitLag.
GameFirst-reported server/ping values remain vendor diagnostic metadata rather
than the controlling Tarkov route outcome.

## 3. Reference architecture

```text
HERO local collector
  - Tarkov process/session detector
  - PresentMon frame-event consumer
  - Win32/PDH system sampler
  - NIC/control-probe sampler
  - Tarkov append-only log parser
  - bounded memory queue and local spool
  - outbound-only mTLS sender
                       |
                       v
ZOE collector API -> SQLite/Parquet -> analyzer -> Performance UI
  - ZOE-local host/NIC/companion observer
  - experiment manifests and manual condition workflow
  - optional router telemetry adapter
```

### Direction of trust

- HERO initiates every network connection.
- ZOE accepts telemetry from the paired HERO certificate.
- HERO exposes no inbound listener and accepts no arbitrary command.
- Test condition selection is manual in v1. A small local HERO tray UI or named pipe may label a test, but ZOE must not remotely execute programs or change routes.
- If future orchestration is needed, HERO may poll a strictly typed, signed run manifest containing labels and sensor modes only. It must not accept shell commands, file paths, or executable arguments.

### Implementation language

The contract is stack-neutral. If the existing companion is .NET, an x64 Windows service plus ASP.NET Core/Kestrel on ZOE is a natural implementation. Rust, Go, or another low-overhead native service is also acceptable. Avoid introducing a second heavy runtime on HERO solely for telemetry.

## 4. HERO collector contract

### Runtime behavior

- Run as a delayed-start Windows service under a dedicated least-privilege identity.
- Use normal or below-normal process priority; never High or Realtime.
- Do not add a Process Lasso exclusion unless logs prove ProBalance is restraining the collector.
- Filter PresentMon to the exact Tarkov PID and process start time.
- Tail only newly appended Tarkov log content; never rescan the entire log tree during a raid.
- Prefer event-driven process/log state changes and direct Win32 APIs.
- Keep WMI/CIM to boot/configuration discovery only, never continuous sampling.
- Aggregate frame events in memory before transport.
- Never block a game-facing thread on ZOE availability, storage, DNS, or TLS retries.

### Authoritative sources and cadence

| Source | API/tool | Normal cadence | Persist/transport |
|---|---|---:|---|
| Frame presentation | PresentMon ETW, Tarkov PID | Per frame | One-second rollups; raw only in diagnostic mode |
| Host CPU | `GetSystemTimes` or PDH | 1 Hz | One-second sample |
| Tarkov CPU | `GetProcessTimes` or PID-bound Process V2 | 1 Hz | One-second sample |
| Tarkov memory | `GetProcessMemoryInfo` | 1 Hz | One-second sample |
| Host memory | `GlobalMemoryStatusEx` plus commit counters | 1 Hz | One-second sample |
| Tarkov I/O | `GetProcessIoCounters` | 1 Hz | Deltas/rates |
| GPU/VRAM | PresentMon Service/vendor API or GPU PDH counters | 1 Hz | One-second sample; unavailable stays null |
| Game-volume disk | PDH or direct volume counters | 1 Hz | One-second sample |
| Ethernet | `GetIfEntry2` | 1 Hz and boundaries | Counter deltas plus link state |
| Gateway RTT | async ICMP | 1 Hz | Success/RTT/timeout |
| External control RTT | two configurable IP anchors | 1 Hz each | Success/RTT/timeout |
| HERO-ZOE transport | batch ACK | every batch | ACK RTT and ingest delay |
| Clock alignment | four-timestamp exchange | 30 seconds | Offset and uncertainty |
| Tarkov logs | append events, polling fallback | event-driven | Allowlisted parsed fields only |
| Static configuration | boot/run start/change | event-driven | Hash plus versioned snapshot |
| Process/config watchers | run/raid boundaries, then 30 seconds | low rate | State-change events only |
| Telemetry batch | persistent HTTPS | every 2 seconds | Maximum 64 KiB uncompressed |

Windows rate counters should be sampled at one second because many require successive samples and the Windows guidance uses at least one-second intervals. PresentMon handles the per-frame path through ETW. See [Microsoft PDH guidance](https://learn.microsoft.com/en-us/windows/win32/perfctrs/using-the-pdh-functions-to-consume-counter-data) and [PresentMon](https://github.com/GameTechDev/PresentMon).

### PresentMon requirements

- Pin and record the PresentMon version.
- Do not mix application-rendered, generated, dropped, or displayed frames without retaining frame type and calculation mode.
- Track the selected swapchain and emit a change event if it changes.
- Record HAGS state because PresentMon documents accuracy caveats for some GPU execution metrics when HAGS is enabled.
- Use frame time/display timing for smoothness. Do not infer network performance from FPS.
- Normal mode stores one-second rollups and a histogram. Raw per-frame output is a manually enabled diagnostic mode with a separate quota and automatic expiry.

PresentMon's console output and metric definitions are documented in its [official repository](https://github.com/GameTechDev/PresentMon/blob/main/README-ConsoleApplication.md).

### Do not require unsupported NIC queries

On HERO's current Realtek driver, `Get-NetAdapterRss` exposes no RSS object and the PowerShell power-management query errors. These two observations must be optional/null rather than collector-fatal. Use direct interface statistics for mandatory NIC health.

## 5. ZOE observer contract

ZOE must measure itself rather than infer that its workload is harmless.

Collect at 1 Hz:

- ZOE total CPU, RAM, disk, GPU, and NIC throughput
- AI companion process CPU, memory, GPU, I/O, and owned network bytes when available
- Telemetry collector CPU, memory, queue depth, write latency, and dropped-record count
- ZOE gateway and external-control RTT
- AI inference/request start/end markers
- Model loads, downloads, updates, cloud sync, capture/encode, stream, and large-transfer markers
- Optional router WAN throughput, drops, and SQM/QoS state through a read-only adapter

The router adapter is optional because the router model/API is not yet specified. It belongs on ZOE; router credentials must never be stored or transmitted by HERO.

## 6. Timestamp and synchronization contract

Every record must include:

```text
utc_ns
qpc_ticks
qpc_frequency
boot_id
sequence
window_start_qpc
window_end_qpc
time_epoch
```

Use `QueryPerformanceCounter` for durations and a precise UTC API only as an anchor. Never calculate a duration using wall-clock time, and never directly compare HERO QPC values with ZOE QPC values. [QueryPerformanceCounter documentation](https://learn.microsoft.com/en-us/windows/win32/api/profileapi/nf-profileapi-queryperformancecounter)

Every 30 seconds perform:

```text
HERO sends t0
ZOE receives t1
ZOE sends t2
HERO receives t3

offset = ((t1 - t0) + (t2 - t3)) / 2
rtt    = (t3 - t0) - (t2 - t1)
```

Store the estimate and uncertainty; never rewrite raw source timestamps. Sleep/resume, a wall-clock step, or boot change starts a new time epoch. Cross-device causal analysis is invalid when alignment uncertainty exceeds 10 ms. Same-host data remains usable.

## 7. Transport, pairing, and privacy

### Required transport

- Persistent HTTPS on one dedicated ZOE LAN port, recommended `7443`
- Mutual TLS with a private local CA or pinned peer certificates
- TLS 1.2 or newer; no certificate-validation bypass
- ZOE certificate must cover its reserved LAN hostname/address
- HERO client key stored non-exportably in the Windows certificate store when supported
- ZOE firewall allows the telemetry port only on the Private profile and only from HERO's reserved LAN address
- HERO has no inbound firewall exception

### Payload restrictions

Do not transmit or persist:

- Raw Tarkov log lines
- Account/session tokens or player identifiers
- Packet payloads
- Public game-server IP addresses
- Unrelated process command lines
- Browser/history content

For a Tarkov endpoint, derive both a host and endpoint identifier on HERO:

```text
server_host_id = truncate16(HMAC-SHA256(pair_secret, normalized_ip))
endpoint_id    = truncate16(HMAC-SHA256(pair_secret, normalized_ip + ":" + port))
```

This permits matching a server host even if the port changes. Secret rotation starts a new endpoint-identity epoch.

### Idempotent batch envelope

```json
{
  "schema_version": 1,
  "host_id": "hero",
  "boot_id": "uuid",
  "seq_start": 1040,
  "seq_end": 1043,
  "sent_utc_ns": 1780000000000000000,
  "records": []
}
```

ZOE responds only after durable acceptance:

```json
{
  "boot_id": "uuid",
  "accepted_through_seq": 1043,
  "server_receive_utc_ns": 1780000000001000000
}
```

Identity is `(host_id, boot_id, sequence)`. Retries must be idempotent. JSON is sufficient at this volume; compress only batches over 32 KiB.

## 8. Local resilience and performance budgets

### HERO buffering

- Bounded in-memory queue, never an unbounded channel
- Normal spool quota: 256 MiB or seven days, whichever is reached first
- Separate raw diagnostic quota: 1 GiB with automatic expiry
- Append-only file or SQLite WAL under `ProgramData`
- Exponential retry backoff with jitter
- Drain historical data at a capped rate and never burst it during a raid
- Preserve raid lifecycle and Tarkov end summaries first
- Drop optional raw frames first, then nonessential diagnostics
- Emit dropped-record counters and data-quality flags

### Observer acceptance budgets

These are project criteria, not universal standards:

- Combined HERO collector CPU: median below 0.5% total, p95 below 1%
- HERO collector working set: below 150 MiB in normal mode
- HERO disk writes: average below 50 KiB/s during a raid
- HERO telemetry LAN traffic: average below 25 KiB/s; p95 below 64 KiB/s
- Dashboard freshness: under three seconds during normal operation
- Full-monitor p99 frametime regression: no greater than `max(1 ms, 3%)`
- Additional 50 ms hitches: no more than 0.2 per gameplay minute

If a budget fails, reduce optional sampling or raw retention. Do not compensate with a higher process priority or affinity rule.

## 9. Session and configuration model

### State machines

```text
Game:
IDLE -> PROCESS_DETECTED -> RUNNING -> EXITED | CRASHED

Raid:
LOBBY -> MATCHMAKING -> LOADING -> IN_RAID -> FINALIZING -> COMPLETE
                                      |                     
                                      +------------------> ABORTED
```

- Identify a game run with `(PID, process_start_time)`, not PID alone.
- Attach PresentMon after detecting `EscapeFromTarkov.exe`.
- Begin and end raid phases using versioned, allowlisted log patterns.
- Preserve every transition as an event.
- After raid end, wait briefly for network statistics and then finalize.
- A crash/process exit produces `ABORTED`; it is never silently discarded.
- If parsing becomes uncertain, keep the telemetry but flag the boundary.

### Configuration epoch

At boot, experiment start, and when a configuration hash changes, capture:

- Windows version/build and relevant update identifiers
- Motherboard, BIOS, chipset, NIC, GPU, game, launcher, agent, and optimizer versions
- Active Windows power plan
- Game Mode, HAGS, V-Sync/VRR, FPS cap, and graphics-settings hash
- Active NIC, link speed, MTU, default route, gateway, DNS, and binding hash
- Process Lasso version, ProBalance state, rule/config hash, and restraint events
- GameFirst installed and active state
- Selected Tarkov launcher region(s) and automatic-selection state
- Optimizer name, version, profile, node/mode, and observed process state
- ZOE companion build/configuration and workload label
- Router firmware and SQM/QoS state when known
- Optional HMAC of public IP and ISP label, with explicit user opt-in

A BIOS, driver, Windows, Tarkov, optimizer, router, or material settings change starts a new epoch. Data from separate epochs may be displayed together but must not be pooled in the primary estimate without explicit stratification.

### Intended versus observed condition

Before matchmaking, the user selects an intended condition:

```text
DIRECT | GEARUP | EXITLAG
```

At raid start, HERO records observed accelerator processes, adapters, routes, GameFirst state, and configuration hash. A disagreement creates `CONDITION_MISMATCH` and excludes the raid from primary A/B calculations.

Every intended/observed condition also records:

```text
gamefirst_mode = DORMANT | OBSERVE_ONLY | MANAGED
gamefirst_profile
gamefirst_policy_hash
gamefirst_router_boost
```

If GameFirst provides an exportable or documented local data surface, the HERO
collector may ingest allowlisted aggregate application/group throughput,
interface/gateway state, and vendor ping/server metadata. UI scraping, packet
capture, undocumented database mutation, and remote control are out of scope.

## 10. Storage model on ZOE

SQLite in WAL mode with one writer is sufficient for normal one-second telemetry. Use Parquet or compressed files only for optional raw per-frame diagnostic chunks.

Minimum entities:

```text
hosts
  host_id PK, role, display_name, certificate_thumbprint

boots
  boot_id PK, host_id, started_utc_ns, qpc_frequency,
  agent_version, config_hash

config_snapshots
  config_hash PK, collected_utc_ns, snapshot_json

experiments
  experiment_id PK, hypothesis, primary_metric,
  start_utc_ns, end_utc_ns, status

conditions
  condition_id PK, route_mode, optimizer_version,
  optimizer_node_mode, region_set, zoe_mode,
  config_hash, condition_json

game_runs
  run_id PK, boot_id, pid, process_start_utc_ns,
  process_end_utc_ns, game_build, end_reason

raids
  raid_id PK, run_id, start_utc_ns, end_utc_ns,
  map, game_mode, server_host_id, endpoint_id,
  experiment_id, intended_condition_id,
  observed_condition_id, status, quality_flags

metric_1s
  host_id, boot_id, sequence PK, raid_id nullable,
  phase, window_start_utc_ns, window_end_utc_ns,
  typed CPU/memory/GPU/I/O/NIC fields, quality_flags

frame_1s
  boot_id, sequence PK, raid_id, phase,
  count, mean_ms, p50_ms, p95_ms, p99_ms,
  p999_ms, max_ms, hitch counts, dropped_count,
  present_mode, frame_type, quality_flags

probe_samples
  host_id, boot_id, sequence, raid_id nullable,
  target_kind, target_id, rtt_ms nullable,
  success, timeout_ms, route_scope

eft_segments
  segment_id PK, raid_id, server_host_id, endpoint_id,
  address_family, rtt_raw_ms, lose_raw,
  sent_raw, received_raw, is_primary_segment,
  parser_version, quality_flags

events
  event_id PK, host_id, boot_id, raid_id nullable,
  utc_ns, event_type, severity, payload_json

agent_health
  host_id, boot_id, sequence, CPU/RAM/disk/network,
  queue_depth, dropped_records, ingest_delay

ingest_batches
  host_id, boot_id, seq_start, seq_end,
  received_utc_ns, payload_hash
```

Missing data is `NULL`, never zero. Retain one-second rows for 90 days by default and raid/configuration summaries indefinitely.

## 11. Canonical metrics

### Primary route outcomes

1. **Blocked raid-level Tarkov RTT difference**  
   Tarkov's raw session-summary RTT, compared within region/date/time blocks. This is the primary route-effect metric.

2. **Network-stability failure rate**  
   Aborted/disconnected/reconnected raids plus descriptive `lose_raw` exceedances. Tarkov's undocumented `lose` field remains raw and is never relabeled as a standardized packet-loss percentage.

3. **Upper-tail route behavior**  
   Across-raid p90 RTT and bad-raid rate, reported only when the sample is large enough.

### Performance guardrails

- Frame-time p99 and p99.9
- Worst-1% mean frame time and its reciprocal
- 50 ms and 100 ms hitch counts per gameplay minute
- Tarkov/optimizer/collector CPU
- Launch, anti-cheat, crash, update, reconnect, and abnormal-exit events

### Driver/diagnostic metrics

- Gateway RTT and timeout rate
- Neutral external-anchor RTT, absolute consecutive RTT delta, and timeout rate
- HERO and ZOE NIC throughput/errors/discards
- ZOE workload and WAN throughput
- Router queue/drop/SQM metrics when available
- Agent overhead, data gaps, and clock uncertainty

Do not call absolute consecutive RTT change standards-compliant "jitter." RFC 3393 uses packet-delay variation terminology and notes ambiguity around jitter. [RFC 3393](https://www.rfc-editor.org/info/rfc3393/)

### Frame definitions

Per one-second window retain:

```text
frame_count
frame_ms_mean
frame_ms_p50
frame_ms_p95
frame_ms_p99
frame_ms_p999
frame_ms_max
hitch_33ms_count
hitch_50ms_count
hitch_100ms_count
dropped_present_count
present_mode
frame_type
```

Session summaries:

```text
fps_mean = displayed_frame_count / valid_seconds

one_percent_low_fps =
  1000 / mean(largest ceil(0.01 * N) displayed-frame times)

relative_stutter =
  frame_ms > max(33.3, 2 * rolling_median_frame_ms_over_5s)
```

Persist the exact calculation version because different products calculate "1% low" differently.

### Active-probe definitions

```text
probe_timeout_rate = timed_out / attempted

rtt_abs_delta_i = abs(rtt_i - rtt_(i - 1))

loaded_latency_p95_delta =
  p95(RTT during controlled load) - p50(RTT during preceding idle)
```

Use fixed, configurable IP anchors verified to respond consistently. Randomize their probe phases slightly. They diagnose the local/access path; they do not substitute for Tarkov's game-path data.

### Tarkov log handling

For every statistics segment, store:

```text
server_host_id
endpoint_id
address_family
port-present boolean
rtt_raw_ms
lose_raw
sent_raw
received_raw
parser_version
evidence_line_hash
```

- Preserve every segment.
- Mark the segment with the largest `sent + received` as primary.
- Flag multi-segment raids and count reconnects.
- Do not average undocumented `lose_raw` values together.
- Emit descriptive flags at `lose_raw >= 0.001` and `>= 0.005` because those thresholds are useful against existing HERO history.
- Keep redacted fixtures and parser tests for every supported Tarkov build.

## 12. Valid analysis windows and quality rules

Separate:

- `LOBBY`
- `LOADING`
- `FIRST_120S`: first two minutes after world-playable detection
- `STEADY`: after 120 seconds until 30 seconds before raid termination
- `FULL_GAMEPLAY`
- `POST_RAID`

A raid shorter than five minutes does not enter the primary latency/frametime comparison, but a crash, disconnect, or optimizer-related launch failure remains a treatment failure.

Primary eligibility requires:

- At least 95% coverage for required one-second streams
- No unexplained required-stream gap longer than two seconds
- Known intended and observed route condition
- Known selected launcher region
- Stable configuration epoch throughout the raid
- GameFirst is `DORMANT`, or `OBSERVE_ONLY` after it passes the observer A/A
  qualification; `MANAGED` is eligible only when it is the declared treatment
- Clock uncertainty no more than 10 ms for cross-device joins
- A supported Tarkov log-parser version or explicit `SERVER_STATS_MISSING`

Never interpolate missing telemetry. A timed-out probe is excluded from latency percentiles but counted in timeout/loss rate.

Minimum quality flags:

```text
SOURCE_MISSING
STALE
CLOCK_UNCERTAIN
TIME_EPOCH_CHANGED
COUNTER_RESET
COVERAGE_LOW
PARSER_ESTIMATED
SERVER_STATS_MISSING
SHORT_RAID
MULTI_SEGMENT
CONDITION_MISMATCH
GAMEFIRST_ACTIVE
MULTIPLE_ACCELERATORS
CONFIG_EPOCH_CHANGED
UPDATER_ACTIVE
ROUTE_CHANGED
ZOE_LOAD_UNKNOWN
```

## 13. Experimental sequence

Do not skip directly to installing route clients.

### Phase 0: freeze and inventory

1. Resolve or deliberately defer BIOS and Realtek-driver updates.
2. Reboot and create the first configuration snapshot.
3. Record GameFirst as `DORMANT`, `OBSERVE_ONLY`, or `MANAGED`; verify all active
   policy controls. Confirm no undeclared tunnel/default route exists and
   Process Lasso remains unchanged.
4. Reserve HERO and ZOE LAN addresses and complete mTLS pairing.
5. Validate timestamps, log parsing, null behavior, and storage.

### Phase 1: observer-overhead A/A

PresentMon remains active in both conditions so the measurement reference is constant:

- **A:** minimal local PresentMon/reference collection
- **B:** full collector, ZOE transport, storage, and live dashboard

Use six randomized 10-minute segments in a repeatable Tarkov Hideout or offline-practice scene, balanced as ABBA/BAAB. Keep the view/path/settings as reproducible as practical.

Pass only if the observer budgets in section 8 are met. This test qualifies the incremental full companion stack; self-reported collector CPU/disk/network budgets cover the remaining instrumentation risk.

### Phase 2: controlled dual-PC/access-path test

A HERO-ZOE `iperf3` LAN test measures LAN capacity, not Internet bufferbloat. For WAN loaded latency, use a stable, authorized remote endpoint capable of rate-controlled traffic; a small dedicated VPS is preferable to an arbitrary public server.

First estimate sustainable upload/download capacity outside a raid. Then run three randomized repetitions of each relevant profile:

```text
30 seconds idle
90 seconds controlled load
30 seconds recovery
```

Profiles:

1. ZOE idle
2. Companion normal
3. Typical stream/encode/AI workload
4. ZOE at 50% upload capacity
5. ZOE at 85-90% upload capacity
6. ZOE at 50% download capacity
7. ZOE at 85-90% download capacity
8. Optional 85-90% bidirectional

During this manually initiated test, HERO probes the gateway and external anchors at 5 Hz. Never run saturation during a live raid.

Provisional operational interpretation at 85-90% load:

- External p95 added latency at or below 15 ms: good
- 15-30 ms: borderline
- More than 30 ms: router SQM becomes the priority before route accelerators
- Gateway latency increase: investigate LAN/router behavior
- Gateway stable but external latency rises: shared-WAN queueing/ISP access path

These thresholds are project decision criteria, not universal networking standards. SQM/CAKE is intended to control latency created by loaded queues. [OpenWrt SQM overview](https://openwrt.org/docs/guide-user/network/traffic-shaping/sqm)

### Phase 3: quiet direct baseline

Collect at least 10 eligible direct raids across three or more days before judging a route client:

- One or two manually selected Tarkov regions
- Stable configuration epoch
- GearUP, ExitLag, VPN, and exit-node routing inactive; GameFirst is either
  `DORMANT` or the same previously qualified `OBSERVE_ONLY` configuration
- ZOE in a declared, fixed workload mode
- No speed test, update, cloud sync, or large transfer
- Patch/backend-maintenance events recorded

This phase establishes normal endpoint and time-of-day variation and validates the parser/dashboard.

### Phase 4: blocked route-optimizer crossover

Conditions are mutually exclusive:

```text
DIRECT
GEARUP
EXITLAG
```

Use a randomized crossover, never "all direct and then all GearUP." For two conditions, use ABBA/BAAB. For three, rotate balanced orders such as:

```text
D-G-E
G-E-D
E-D-G
```

Assign the condition before matchmaking. Use one launcher region per block. Adaptive optimizer node switching remains part of the treatment and should be recorded rather than excluded.

Sample targets:

- Screening: eight eligible raids per condition
- Decision-quality: 20 eligible raids per condition
- At least five days and multiple evening/time blocks

Do not claim a winner from screening unless a condition causes clear failures or large degradation.

### Phase 5: realistic 2x2 interaction

After selecting a route candidate and addressing any loaded-latency problem:

```text
DIRECT vs winning optimizer
x
ZOE quiet vs normal companion/stream workload
```

Use realistic ZOE load, never saturation load, during live raids. This phase determines whether the selected route remains beneficial in normal dual-PC use.

## 14. Statistical plan

The primary estimand is the intention-to-treat effect of selecting a route condition before matchmaking. If an optimizer changes the BSG endpoint ultimately assigned, that is part of its real user outcome.

Define:

```text
block_id = selected_region * calendar_date * two_hour_local_time_band
```

Primary analysis:

1. Calculate each condition's raid-level outcomes inside every block.
2. Calculate condition-minus-direct differences within blocks.
3. Give each block equal weight.
4. Bootstrap whole blocks 10,000 times for a 95% interval.
5. Optionally run a randomization test by permuting labels only inside their assigned blocks.

Report distributions, sample counts, medians, p90/p95 where supported, effect sizes, and intervals. A p-value alone is insufficient.

Endpoint-matched sensitivity analysis:

1. Select `server_host_id` values seen under direct and candidate conditions.
2. Calculate each server host's condition-median difference.
3. Take the equal-weight median across matched hosts.
4. Bootstrap server hosts.

A mixed-effects sensitivity model may use:

```text
outcome ~ route_condition
        + selected_region
        + map
        + game_mode
        + local_hour
        + zoe_wan_load
        + route_condition:zoe_wan_load
        + (1 | server_host_id)
        + (1 | calendar_date)
```

Treat the model as secondary because many BSG endpoints may appear only once. Never pool across major Tarkov patches. Analyze FPS/frametime separately by map/mode because live-raid workload variation is large.

## 15. Decision policy

A route candidate is a strong network win if either:

- Raid-level Tarkov RTT improves by at least 5 ms and the blocked-bootstrap interval excludes material degradation; or
- Median RTT is noninferior, no more than 3 ms worse, while across-raid p90 improves by at least 10 ms and stability events move favorably.

Guardrails:

- No p99 frametime degradation greater than `max(1 ms, 3%)`
- No optimizer/collector CPU increase greater than two percentage points
- No added launch, anti-cheat, crash, disconnect, reconnect, or update failures
- No clear worsening of `lose_raw >= 0.001` or `>= 0.005` event rates
- No observer-budget or data-quality failure that explains the apparent gain

If the result is within approximately plus/minus 5 ms and stability is unchanged, **direct routing wins** on cost and complexity. If primary and endpoint-matched analyses conflict, report **inconclusive** and collect more blocks.

## 16. Diagnostic interpretation

| Observation | Most likely layer to investigate |
|---|---|
| Gateway RTT rises | HERO LAN, adapter, switch, or router |
| Gateway stable; external RTT rises with ZOE load | Shared-WAN queueing or ISP access path; evaluate router SQM |
| Gateway/external controls stable; Tarkov RTT/`lose_raw` worsens | BSG server/path/peering; route optimizer may help |
| Network stable; frame p99/hitches worsen | HERO/game/render/CPU/GPU/storage |
| Only HERO-ZOE ACK RTT rises | Local cross-device path or ZOE ingest pressure |
| Collector health worsens before game metrics | Measurement contamination |
| Clock uncertainty high | Cross-device correlation is inconclusive |

## 17. Dashboard requirements

### Live raid view

- Current game/raid phase and configuration epoch
- Intended and observed route condition
- Frame time p50/p95/p99, FPS, and hitch markers
- Tarkov, optimizer, and collector CPU/RAM
- GPU/VRAM and game-volume I/O
- HERO gateway/external probes and NIC throughput
- ZOE workload/NIC throughput and HERO-ZOE ACK RTT
- Clock uncertainty, coverage, dropped records, and prominent validity flags

### Raid review

- Synchronized timeline with event markers
- Separate HERO frame, HERO network-control, Tarkov-session, and ZOE-load lanes
- Raw source/quality label for every metric
- Full/first-120-seconds/steady analysis-window selector
- Configuration snapshot diff from the preceding raid

### Experiment view

- Eligible and excluded sample counts with reasons
- Distribution plots, not only averages
- Condition medians and blocked differences
- Across-raid upper-tail and bad-raid rates
- Endpoint-matched sensitivity result
- Frame/compatibility guardrails
- Configuration epochs and patch boundaries
- A conclusion limited to `WIN`, `TIE/DIRECT`, `HARM`, or `INCONCLUSIVE`

Never collapse frame performance, access-path probes, Tarkov session data, and vendor-reported values into one score.

## 18. Required failure behavior

- ZOE offline: spool locally and back off; gameplay collection continues.
- Certificate failure: spool and alert; never fall back to plaintext.
- Queue pressure: discard raw diagnostic frames first.
- Counter unavailable: emit `NULL` plus `SOURCE_MISSING`, not zero.
- Counter reset: begin a new delta baseline and flag it.
- Tarkov log format change: flag parser failure; do not transmit unmatched raw lines.
- PresentMon/ETW unavailable: continue system/network/log telemetry and emit one failure event.
- Sleep/resume or clock step: create a new time epoch.
- Disk quota reached: preserve summaries and evict oldest raw/optional data.
- Duplicate/out-of-order batches: resolve using boot and sequence identity.
- Optimizer changes route/node/interface: record it; never alter it.
- Configuration changes mid-block: close the block and begin a new epoch.

## 19. Developer acceptance tests

- Four-hour soak with gameplay-like telemetry
- PresentMon PID/swapchain rollover test
- Kill ZOE for 15 minutes; verify priority-data recovery without a raid-time burst
- Retry identical batches; verify no duplicates
- Revoke HERO's client certificate; verify rejection and no plaintext fallback
- Rotate/truncate Tarkov logs while collecting
- Feed redacted old/new log fixtures and verify parser versioning
- Kill Tarkov mid-raid and verify `ABORTED`
- Force a wall-clock adjustment and verify monotonic ordering
- Disable an expected counter and verify `NULL`, not zero
- Reset a NIC counter and verify delta re-baselining
- Activate a fake second accelerator process and verify condition invalidation
- Verify all HERO CPU/RAM/disk/LAN budgets
- Verify no HERO inbound listener, remote shell, or route-changing API

## 20. Recommended implementation slices

### Milestone 1: trustworthy local observer

- HERO service skeleton and self-health
- Tarkov PID/start-time state machine
- PresentMon per-frame ingest and one-second rollup
- Core Win32/PDH/NIC metrics
- Append-only Tarkov parser with redacted fixtures
- Configuration snapshot and epoch hash
- Local SQLite/spool

### Milestone 2: safe dual-PC telemetry

- Pairing and mTLS
- Idempotent batched ingest
- QPC/UTC time epochs and clock exchange
- ZOE observer
- Live validity/overhead UI
- Offline/retry/backpressure tests

### Milestone 3: experimental workflow

- Manual condition manifests
- A/A observer qualification
- Direct baseline eligibility
- ABBA/rotating crossover scheduler
- Exclusion reasons and configuration diffs
- Blocked and endpoint-matched analysis

### Milestone 4: network qualification

- Manually initiated loaded-latency mode
- Optional authorized remote load target
- Optional router telemetry/SQM adapter
- Realistic ZOE workload interaction experiment

## 21. Tailscale decision

Keeping Tailscale uninstalled on HERO is reasonable for this project. Same-LAN telemetry does not require it, and removing it simplifies the baseline. Its prior presence was not evidence of a Tarkov problem: without an exit node, Tailscale normally routes only tailnet traffic rather than general Internet traffic. [Tailscale exit-node behavior](https://tailscale.com/docs/features/exit-nodes)

Tailscale becomes useful again if Kaden needs secure off-site access. The cleaner architecture would be:

- Tailscale on ZOE and the remote client only
- Remote access terminates at ZOE's companion/dashboard
- HERO remains LAN-only and tunnel-free
- No Tailscale exit node for HERO route experiments
- No advertised route that captures HERO's public game traffic

Tailscale uses direct WireGuard connections where possible and relays when direct connectivity cannot be established. That performance distinction matters for remote dashboard use, but not for Tarkov's direct Internet route when HERO is not using an exit node. [Tailscale connection types](https://tailscale.com/docs/reference/connection-types)

## 22. Primary references

- [Microsoft: Event Tracing for Windows](https://learn.microsoft.com/en-us/windows/win32/etw/about-event-tracing)
- [Microsoft: Performance Data Helper](https://learn.microsoft.com/en-us/windows/win32/perfctrs/using-the-pdh-functions-to-consume-counter-data)
- [Microsoft: QueryPerformanceCounter](https://learn.microsoft.com/en-us/windows/win32/api/profileapi/nf-profileapi-queryperformancecounter)
- [Microsoft: GetIfEntry2](https://learn.microsoft.com/en-us/windows/win32/api/netioapi/nf-netioapi-getifentry2)
- [GameTechDev/Intel: PresentMon](https://github.com/GameTechDev/PresentMon)
- [OpenWrt: Smart Queue Management](https://openwrt.org/docs/guide-user/network/traffic-shaping/sqm)
- [Tailscale: Connection types](https://tailscale.com/docs/reference/connection-types)
- [ASUS: ROG CROSSHAIR X870E HERO support](https://www.asus.com/us/supportonly/rog%20crosshair%20x870e%20hero/helpdesk_download/)
- [ASUS: GameFirst VI introduction, monitoring, policy, TCP, and router controls](https://www.asus.com/support/faq/1042778/)
