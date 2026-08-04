# Stream Deck adapter

First-party Stream Deck controls for Tarkov AI Companion. This package is a
thin T0 distribution adapter over the Electron control contract in
[`docs/spec/CONTRACTS.md` §5.8](../../docs/spec/CONTRACTS.md); it owns no player
or raid state.

## Install for development

```powershell
corepack pnpm streamdeck:install
corepack pnpm --filter @tac/streamdeck exec streamdeck restart com.vhtech.tac
```

The link targets `com.vhtech.tac.sdPlugin` in this workspace. Build artifacts
inside `bin/` and generated PNG icon copies are ignored. Create a distributable
installer with `corepack pnpm streamdeck:pack`.

## Recommended 15-key layout

| Row | Key 1 | Key 2 | Key 3 | Key 4 | Key 5 |
|---|---|---|---|---|---|
| 1 | Raid Status | Raid Panel | Latest Review | Sync Logs | Show Companion |
| 2 | Pulse 1 | Pulse 2 | Pulse 3 | Pulse 4 | Pulse 5 |
| 3 | Leave available for existing stream/system controls | | | | |

Add actions from the **Tarkov AI Companion** category. Existing physical
profiles are intentionally never rewritten as raw `ProfilesV3` JSON.

## Runtime behavior

- Electron must be running and listening on `127.0.0.1:3140`.
- Every non-health call carries the fixed local control header required by the
  desktop bridge.
- Raid Status refreshes every five seconds and opens the Raid Panel on press.
- Pulse actions preserve the service's active-raid guard and show the standard
  Stream Deck success/error animation.
- Sync performs one cursor-based read from the configured HERO log mount. It
  does not enable SMB polling.

Elgato MCP 7.4 controls a separate MCP/virtual deck. Companion actions can be
placed there when AI execution is useful, but the MCP server does not design or
rewrite the physical 15-key profile.
