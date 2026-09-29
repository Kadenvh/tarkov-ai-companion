# VISION — Tarkov AI Companion

> **Everything a Tarkov player could dream of. No gaps.**
> One local-first, AI-driven companion that knows the game, knows *you*, and turns every session into measurable progress.

## Why this exists

Tarkov is the deepest progression game ever shipped, and its tooling ecosystem is a scatter of single-purpose reference sites: one for prices, one for checklists, one for maps, one for metas. The player is the integration layer — alt-tabbing, cross-referencing, holding the plan in their head. Post-1.0 the stakes rose: progression is permanent, story choices are irreversible, prestige is the only do-over. Nobody built the brain that sits above all of it.

**Tarkov AI Companion is that brain — "The Coach."** Not another tracker. Not another wiki mirror. The player supplies intent: character, mode, target outcome, constraints, and any route they simply want to run. The Companion reconstructs state, resolves the complete dependency path, and compresses raids-to-goal without pretending to make small human choices on the player's behalf. It speaks up when evidence, sequencing, or an irreversible choice matters—not to manufacture decisions the player never delegated.

## The dream (full scope)

**Progression intelligence** — the core moat
- User-selected finish lines: Kappa, Lightkeeper, a story ending, prestige, level, or a custom task set
- Per-raid task batching from a real solver (never "a sorted list" — an actual plan)
- Story chapters, all 4 endings, optional branches, decision foresight ("this choice locks out Savior")
- Kappa, Lightkeeper, hideout, prestige — goal-conditional, multi-objective, replanned after every raid
- XP/level simulation: know you'll hit the Collector level-45 gate before it stalls you
- Quartermaster: plan-tied buy/barter/craft/find lists, craft-timer scheduling, FIR routing

**Personal intelligence**
- User-specific data & insights: raid history, survival by map/time, economy & net-worth curves, playstyle fingerprint
- Progression-derived utility: compatible active objectives, downstream unlocks, Kappa/Lightkeeper relevance, branching, difficulty, and reviewed personal effort determine the map — taste never overrides valuable work
- Every recommendation personalized and explained with receipts

**Environment intelligence**
- Optimal & trending in-game settings and configurations (graphics, sound, controls) with one-click apply
- NVIDIA Control Panel / driver-profile optimization (fully outside the game — zero risk)
- Performance monitoring: frame telemetry per map/settings combo, regression detection after patches

**Your setup, connected** — the environment layer, generalized
- Connectors: bring your *own* tools — Wootility, SteelSeries Sonar, the NVIDIA app — and the Coach reads (and, opt-in, orchestrates) them. Capability-first, so your alternatives work just as well. Account-safe and out-of-process, always.
- Sources: every external data plane (tarkov.dev, TarkovTracker, the wiki) behind one disciplined client — cache-first, quota-aware, resilient to outages. We *read* TarkovTracker as your live progress (TarkovMonitor already feeds it) instead of fighting its write quota. Monitor everything, as efficiently as possible.

**In-raid intelligence** (risk-gated, honest)
- Automatic map loading and live position (screenshot-position, proven safe)
- Spawn-aware pathing: from your spawn, the optimal route through tonight's objectives to extract
- Vision/OCR local models where ToS-validated — always feature-flagged, always the player's choice

**Platform**
- **One application:** the whole suite ships as a single installable Windows app (`.exe`/`.msi`) — service, agent, UI, and the live monitor behind one launch, no terminal. It sits on your second monitor like it belongs there.
- Auto-updating, patch-aware (data snapshots + wiki drift detection survive every BSG reshuffle)
- Agentic to the core: Claude plans, narrates, replans, and answers — grounded in the solver and your state, never guessing
- Community-ready as a **local-first plugin + overlay + published guide/dataset** — shareable without becoming a hosted service; squad-aware later. Only ever if it stays true to the daily driver first.

## Doctrine (the identity)

1. **Grounded > generative.** The AI never freelances game facts. Solver + data are ground truth; the model narrates and adapts.
2. **No gaps, but no rebuilds.** If the ecosystem already does it well (prices, maps, scanners), we integrate it. We build only what doesn't exist.
3. **Local-first intelligence.** TarkovTracker is authoritative for current progression; the local event ledger is authoritative for supplemental evidence, analysis, preferences, and planning. Cloud services never own the Coach's personal model.
4. **Safe > clever.** Read-only on everything the game writes. No memory, no injection, no input automation — ever. Gray-zone features ship feature-flagged and default-off. We keep the account.
5. **Honest ceilings.** If the data can't support a feature (logs don't contain hideout state), we say so and design the best legitimate approximation — we don't pretend.
6. **Progression is the product.** Every feature must move the player toward a goal faster or make the next session smarter. Delight is measured in saved raids.
7. **The player owns intent.** The Companion optimizes the path after the player chooses the character and goal. It does not recommend who to play, invent a “tonight,” or spend attention on obvious choices.
8. **Knowledge before recommendations.** A plan is only as valuable as its task, objective, story, prestige, and unlock graph. Canonical IDs, provenance, cross-source reconciliation, and visible uncertainty are release gates—not data chores deferred behind UI work.

## Who it serves

First: **Kaden** — fast-paced, progression-driven, Kappa/endings/Lightkeeper-focused, already skilled, allergic to wasted raids. The companion earns its place on the second monitor every single session, or it has failed.

Eventually, maybe: every Tarkov player who has ever alt-tabbed to a wiki mid-raid.

---
*Companion documents: [NORTH-STAR.md](NORTH-STAR.md) (how we decide and measure) · [SPEC.md](SPEC.md) (what we build, exactly) · [docs/DESIGN.md](docs/DESIGN.md) (architecture) · [docs/research/](docs/research/) (verified evidence base)*
