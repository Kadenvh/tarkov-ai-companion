# HERO telemetry collector

Self-contained Windows x64 observer for the dual-PC experiment. It samples
host CPU/memory, aggregate active-NIC throughput, Tarkov PID CPU/memory when
present, and collector health at 1 Hz. Missing GPU/disk/frame sources remain
`null` with `SOURCE_MISSING`. Batches use a bounded 256 MiB local spool and
outbound-only pinned mTLS to ZOE.

Build and stage on ZOE:

```powershell
pwsh -NoProfile -File scripts/workspace/stage-hero-collector.ps1
```

Copy the ignored `apps/hero-collector/dist` directory to HERO, then run from an
Administrator PowerShell on HERO:

```powershell
pwsh -NoProfile -File .\install-on-hero.ps1
```

The installer copies the bundle under ProgramData, restricts the client-key
ACL, and creates a delayed startup task running as `LOCAL SERVICE`. It adds no
inbound listener or firewall rule. PresentMon, Tarkov log lifecycle parsing,
GPU/disk counters, and configuration snapshots are later collector slices.
