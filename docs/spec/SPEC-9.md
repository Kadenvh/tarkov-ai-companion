# SPEC-9 — Desktop App Shell & Packaging (M11)

> Status: **M11.1 + M11.2 + M11.4 shipped** — the installable Electron shell and first-party Stream Deck control/status adapter are built. **MSI deferred** (WiX needs a committed `.ico` + author). M11.3 auto-update remains open. Where this and [CONTRACTS.md](CONTRACTS.md) disagree, CONTRACTS wins. Module **M11**.

## Decision: **Electron**, not Tauri

The runtime is Node all the way down — `@tac/service` uses **`node:sqlite`** (Node 26 builtin), `@tac/agent` uses `@anthropic-ai/claude-agent-sdk`, and the watchers are Node fs/child_process. Tauri's Rust backend + OS webview would fight every one of those. Electron bundles Node + Chromium, and `electron-builder` emits both **NSIS `.exe`** and **`.msi`** — matching the installable tray-app UX Kaden wants (the TarkovMonitor parallel). **Call: Electron.**

## Architecture — shell wraps, does not rewrite

The Electron **main process is a lifecycle manager**, not a new backend:

- **Sidecars, not in-process.** Main spawns the *existing* `@tac/service` (`3141`) and `@tac/agent` (`3142`) as child processes on a **bundled Node 26 runtime**. This is deliberate: Electron's own bundled Node may not expose the experimental `node:sqlite`, so the service must run on real Node 26 — running it as a sidecar preserves the DB layer with **zero rewrite**. `@tac/monitor` (`3143`) is spawned optionally.
- **Renderer = the existing web app.** A `BrowserWindow` points at `http://127.0.0.1:3141` — the service already serves `apps/web/dist` + `/api` + `/ws` (CONTRACTS §5/§6). No separate renderer build pipeline.
- **Tray + lifecycle.** Tray icon (show/hide, quit), single-instance lock, optional launch-on-startup, health wait (don't open the window until `/api/health` is 200), graceful shutdown that kills sidecars, crash-restart with backoff.
- **Ports stay env-driven** (`TAC_PORT` etc., CONTRACTS §2); shell picks free ports if the defaults are taken and passes them to the renderer.

```
apps/desktop  (@tac/desktop, Electron main + preload)
  main.ts       spawn service/agent sidecars, tray, window, single-instance, lifecycle
  preload.ts    minimal contextBridge (app version, open-external, restart-service)
  resources/    bundled Node 26 runtime + packaged service/agent + icons
  electron-builder.yml   nsis + msi targets, appId, version from root package.json
```

`apps/streamdeck` is a sibling distribution adapter. The official Elgato SDK
plugin calls Electron's loopback-only `127.0.0.1:3140` bridge; Electron proxies
service actions through its selected runtime port. This keeps window control in
the shell and prevents the plugin from depending on a hard-coded fallback
service port.

## Deliverables (testable)

- **M11.1 Shell + sidecars.** Spawn/supervise service (+agent), health-gate the window, tray, single-instance, clean shutdown. Test: launching the built app serves the UI and `/api/health` is green; quitting leaves no orphan Node processes.
- **M11.2 Installer.** `corepack pnpm app:dist` → signed-or-unsigned NSIS `.exe` under `dist/`; MSI remains deferred. Test: installer runs, app launches, uninstall removes cleanly. (Code-signing deferred — personal/unsigned first; document SmartScreen prompt.)
- **M11.3 Auto-update (deferred, reserved).** electron-updater feed — out of scope for v1, noted so the app is structured for it (versioned artifacts, update channel).
- **M11.4 Stream Deck.** First-party actions for app/Panel/Review, on-demand
  Sync, live raid/pulse status, and pulse 1–5. The official CLI validates,
  packages, links, and restarts the plugin without raw profile mutation.

## UI elevation sub-track (the "humiliating UI" fix)

Separate from packaging, the renderer remains React/Vite and now uses the
TarkovTracker-adapted design system across its unique surfaces. The full-app IA
is consolidated around Next → Raid Workspace → System; the compact Raid Panel
reuses the live component. Commodity tracker/map/database surfaces remain with
their upstream owners.

## Open questions
- Code-signing cert (SmartScreen) — personal use can ship unsigned; revisit if distributed (H3).
- `@tac/monitor` remains a legacy prototype; the shell uses the native compact Raid Panel instead of embedding it.
- Bundled Node 26 runtime sourcing for `electron-builder` extraResources (pin the version that ships `node:sqlite`).
