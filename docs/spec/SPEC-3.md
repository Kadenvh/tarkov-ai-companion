# SPEC-3 — AI Copilot (M4)

> Phase spec derived from [SPEC.md](../../SPEC.md) module **M4** (P3, plus M4.5 from P4). Status: **COMPLETE** — `apps/agent` is built, tested, and live on Zoe through the Agent SDK.

## Objective
Claude over ground truth: conversational answers use service tools; briefing
and debrief narration receives a complete evidence packet assembled before the
model call. Zero unsourced game facts, explainable everywhere, with deterministic
Coach output when no model backend is available (CONTRACTS §8).

## Scope (`apps/agent`, port 3142)
Tool-armed agent (M4.1), NL goal intake (M4.2), per-raid briefing (M4.3), event-driven replan (M4.4), and bounded global calibration proposals (M4.5). The agent talks to the world exclusively through the `@tac/service` HTTP/WS API (CONTRACTS §1) — it imports no game packages and holds no game state.

## Deliverables & status

| ID | Deliverable | Req | Status |
|---|---|---|---|
| 3.1 | `model.ts` — `ModelClient` abstraction with three backends: `AgentSdkClient` (`@anthropic-ai/claude-agent-sdk`, rides the machine's Claude Code login, tools exposed as an in-process SDK MCP server, built-in tools disabled), `ApiClient` (`@anthropic-ai/sdk` manual tool loop, `claude-opus-4-8` default, adaptive thinking on non-forced calls), `MockClient` (deterministic scenario table that executes the REAL tool executors). Selection: `TAC_AGENT_BACKEND=agent-sdk\|api\|mock`, `TAC_AGENT_MOCK=1` override; `agent-sdk` default | M4.1 | ✅ |
| 3.2 | `tools.ts` — CONTRACTS §8 tool belt: `get_state`, `get_plan`, `get_quartermaster`, `get_story`, `get_foresight`, `set_goals`, `lookup_task`, `wiki_cite`; zod input schemas + executors over the service REST API (`TAC_SERVICE_URL`, default `http://localhost:3141`); `wiki_cite` is pure URL construction (no network) | M4.1 | ✅ |
| 3.3 | `grounding.ts` — system prompt: never state a game fact not returned by a tool this conversation; cite the source tool; training knowledge declared stale; refuse 1.1.0/unreleased speculation; concise player-facing tone | M4.1 | ✅ |
| 3.4 | `goals-intake.ts` — NL text → `{goals, notes}` via tool-forced JSON extraction (`emit_goals` capture tool, zod-validated, in-loop retry on validation failure + one whole-call retry) → persisted through the contracted `set_goals` tool without changing planner utility | M4.2 | ✅ canonical example round-trips |
| 3.5 | `coach.ts` + `briefing.ts` — typed briefing/debrief packet assembly, source tags, deterministic fallbacks, optional no-tools narration, and programmatic word caps. Briefing binds selected plan + preparation/economy + foresight + progression; debrief binds Ledger outcome + captured plan + Review + progression + next action | M4.3 | ✅ |
| 3.6 | `replan.ts` — `ReplanPipeline`: global-WebSocket client to service `/ws`, exponential-backoff auto-reconnect, `raid.ended` → 3 s debounce → fresh `GET /api/plan` → next-raid briefing → `POST /api/notify {title, body}`; idempotence guard keyed on raid `sid` (LRU-capped), dropped on failure so retries stay possible | M4.4 | ✅ |
| 3.7 | `weights.ts` — `proposeWeights({fingerprint, weights})`: pure + deterministic; bounded global task/XP nudges from `task_focus_ratio` only with a sufficient, non-low-confidence sample; map selection remains progression-derived; every change carries a human-readable rationale and is **never auto-applied** | M4.5 | ✅ |
| 3.8 | `server.ts` + `main.ts` — Fastify on 3142: `POST /chat` (per-session in-memory history, 32-session LRU, 40-message cap), `POST /briefing`, `POST /debrief`, `GET /health`, `GET /propose-weights`, `POST /goals-intake`; chat backend failures return 503 while Coach narration falls back deterministically; `/health` always 200 | M4.1–M4.5 | ✅ |
| 3.9 | `scripts/backend-smoke.ts` (`corepack pnpm --filter @tac/agent smoke`) — one-shot real-backend init check | — | ✅ |
| 3.10 | README (run, env, Windows auto-start, auth note) + this spec | — | ✅ |

## Acceptance (M4 rows)

- **M4.1** — tool results are the only data channel; system prompt forbids unsourced facts and requires per-fact tool citations; mock-driven tests assert real service JSON flows into replies and that tool failures surface as errors, never invented answers. **Met** (live-LLM eval set = integration wave).
- **M4.2** — *"Kappa + Savior before prestige, hate Lighthouse"* → `goals:[{type:"kappa"}]` + a Savior story-ending guard note; map taste is intentionally ignored and `POST /api/goals` receives no weights. **Met.**
- **M4.3** — briefing <200 words (enforced); briefing/debrief facts and numbers are frozen in a returned evidence packet before narration; citations resolve to the packet's service endpoints; deterministic fallback is tested with the backend unavailable. **Met.**
- **M4.4** — WS `raid.ended` → replan → briefing → `POST /api/notify` fires end-to-end over a real WebSocket in tests, with idempotence and failure-retry proven. Replay against real logs rides the service's watcher (integration wave). **Met at app level.**
- **M4.5** — sparse/low-confidence evidence yields no change; bounded task/XP proposals are rationalized, deterministic, pure, and surfaced via `GET /propose-weights`; maps are never adjusted and confirmation is required. **Met.**

## Test evidence
The agent suite covers packet selection, captured-plan/review linkage,
source-tagged deterministic prose, model narration, model-unavailable fallback,
HTTP surfaces, and the raid-end replan notification path. The repository-wide
validation count is recorded in the implementation handoff, not frozen here.

## Live smoke (2026-07-11, this machine)
- Booted `apps/service` on **3191** with `TAC_NO_WATCH=1` + temp `TAC_DATA_DIR`, seeded level 15 via `POST /api/state/manual`; booted the agent on 3199 (mock backend). `POST /briefing {raidIndex:1}` returned a structured, grounded briefing built from the **real** planner/quartermaster/foresight over the committed 1.0.6 snapshot:
  > "Raid 1 (get_plan): 653e6760052c01c1c805532f. Batch order: Saving the Mole — Kappa-required; then Burning Rubber — … Bring (get_quartermaster): 5000x Dollars (trader, 705000 roubles), 3x Aseptic bandage (find-in-raid), … Warnings (get_foresight): completing Supply Plans fails Kind of Sabotage; … Level 16 into the raid, 17 after."
  `/chat` ("what level am I?" → "You are level 15 (get_state).") and `/propose-weights` (empty journal → `noChange:true`) also verified live.
- The original 2026-07-11 Desktop-only authentication blocker was resolved
  during integration. On 2026-07-30 the live `/health` reports
  `backend: agent-sdk`, `backendAvailable: true`, and
  `serviceReachable: true`. The explicit 503 degradation path remains tested.

## Design decisions
- **Mock executes real executors.** `MockClient` is a scenario table over the *actual* tool belt, so every test crosses the HTTP boundary into the (stub) service — grounding is tested as plumbing, not as prompt text alone.
- **Forced-tool JSON extraction** for goals intake (`emit_goals` capture tool) instead of free-text JSON parsing: validation failures are reported back into the loop for a model-side retry, and the belt stays available for context lookups.
- **Evidence precedes prose.** The Coach gathers every required service payload once, constructs a typed packet, then invokes the model without tools. Model failure returns the deterministic packet narration instead of taking briefing/debrief offline.
- **Word cap is code, not vibes**: overlong narration is truncated at a sentence boundary and flagged `truncated`.
- **`available()` is honest on Windows**: it detects the standalone-CLI credential file (`claudeAiOauth`) or env keys; a Desktop-only login correctly reports `backendAvailable:false` on `/health`.
- **Plan envelope tolerance**: the live service returns `GET /api/plan` as `{hash, builtAt, goals, weights, plan}`; agent-side plan consumers (`unwrapPlan`, `lookup_task` fallback) accept both the envelope and a flat `Plan`.
- **Forced `tool_choice` disables adaptive thinking** on the `api` backend for that call (API incompatibility); non-forced calls run `thinking:{type:"adaptive"}` on `claude-opus-4-8`.

## Deviations / documented API additions
- **`POST /goals-intake {text}`** on the agent (3142) — addition beyond the core conversation and Coach surfaces; it is the NL box endpoint the web Goals view calls (directly or via a service proxy). No contracted route was changed or removed.
- **`GET /propose-weights`** returns `{proposed, changes, noChange, current}`; the proposal is **not** persisted to `meta.learnedWeights` by the agent — persistence happens when the user confirms (a `POST /api/goals` write, or a future service-side confirm endpoint). Rationale: the agent is stateless by contract; auto-persisting even a "proposed" blob would create a second writer to the profile DB.
- **Consumed service extensions** (provided by the live `apps/service`): `GET /api/insights/fingerprint` (M7.3 payload) and `POST /api/notify` (§8). `lookup_task` prefers `GET /api/graph/task?name=` and degrades gracefully (plan-scan + graph summary) when the service 404s it.
- `@anthropic-ai/sdk` kept alongside the agent SDK as the `api` backend (CONTRACTS §8 anticipates `ANTHROPIC_API_KEY` support).

## Operating notes
1. Re-run `corepack pnpm --filter @tac/agent smoke` after authentication or
   backend changes.
2. Service proxy (§5.5) points at `TAC_AGENT_URL`/`TAC_AGENT_PORT`; agent `/health` shape is `{ok, backend, backendAvailable, serviceReachable}`.
3. The web Goals NL box should call `POST /api/agent/chat` for conversation and (proxied) `/goals-intake` for structured extraction; render `toolCalls[]` as the "why/how sourced" affordance.
4. Calibration-apply UX: fetch `GET /propose-weights`, show global `changes[].rationale`, and on confirm write `proposed` via `POST /api/goals` (optionally mirroring to `meta.learnedWeights`). Map utility is never user- or agent-overridden.
