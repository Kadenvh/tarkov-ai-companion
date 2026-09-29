import { createHash } from "node:crypto";
import { z } from "zod";
import { KAPPA_REWORK, loadTraders, type LoadedWorld } from "@tac/data-core";
import {
  buildPlan,
  taskExclusivityWarnings,
  toSim,
  wantsKappa,
  LevelCurve,
  PlayerState,
  DEFAULT_WEIGHTS,
  type ExclusivityWarning,
  type Goal,
  type LoyaltyTargets,
  type Plan,
  type PlannerWeights,
} from "@tac/planner";
import { missionEvidence, type MissionEvidence, type ProfileStore } from "@tac/state-engine";
import { compileGoals, type GoalCompilationReceipt } from "./goal-receipt.js";

/**
 * Plan pipeline (M3.2 service wiring): store.toPlayerState() →
 * compileGoals(goals from meta) → buildPlan(horizon, weights) → attach
 * per-raid foresight warnings + a content hash. Cached per horizon; the cache
 * is invalidated on `state.changed` and rebuilt after a ~1.5 s debounce,
 * broadcasting `plan.updated` when the plan content actually changed.
 */

export const DEFAULT_HORIZON = 10;
export const MAX_HORIZON = 25;
export const DEFAULT_GOALS: Goal[] = [{ type: "kappa" }];
export const PLAN_DEBOUNCE_MS = 1500;
export const EFFORT_MINIMUM_SAMPLES = 3;

// zod boundaries for the meta-persisted planner inputs (CONTRACTS §5.2 POST /api/goals)
export const GoalSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("kappa") }),
  z.object({ type: z.literal("lightkeeper") }),
  z.object({ type: z.literal("ending"), endingId: z.enum(["savior", "survivor", "fallen", "debtor"]) }),
  z.object({ type: z.literal("prestige"), level: z.number().int().min(1).max(6) }),
  z.object({ type: z.literal("level"), level: z.number().int().min(1).max(79) }),
  z.object({ type: z.literal("tasks"), ids: z.array(z.string()).min(1) }),
]);

export const WeightsSchema = z.object({
  task: z.number(),
  xp: z.number(),
  criticality: z.number(),
  // added in SPEC #12; default keeps weights stored before the rework valid
  loyalty: z.number().default(DEFAULT_WEIGHTS.loyalty),
});

export interface RaidForesight {
  raidIndex: number;
  warnings: ExclusivityWarning[];
}

export interface PlanBundle {
  hash: string;
  builtAt: string;
  buildMs: number;
  horizon: number;
  goals: Goal[];
  weights: PlannerWeights;
  goalReceipt: GoalCompilationReceipt;
  plan: Plan;
  /** foresight warnings per planned raid (index-aligned with plan.raids) */
  foresight: RaidForesight[];
  /** display names for every map id in plan.raids (+ "any") — consumers must never show raw ids */
  mapNames: Record<string, string>;
  mission: {
    calibrationEnabled: boolean;
    minimumSamples: number;
    evidence: MissionEvidence;
  };
}

export function effortCalibrationEnabled(store: ProfileStore): boolean {
  return store.getMeta("effortCalibrationEnabled") === "true";
}

/**
 * Kappa loyalty targets (SPEC #12): LL4 thresholds for the rework's seven
 * traders, read from the active snapshot's trader roster, plus the player's
 * current Fence rep. Traders missing an LL4 tier (data drift) are skipped —
 * the plan then simply reports fewer targets rather than inventing thresholds.
 */
export function kappaLoyaltyTargets(world: LoadedWorld, state: PlayerState): LoyaltyTargets {
  const traders = loadTraders(world.mode, world.ref);
  const targets = KAPPA_REWORK.loyaltyTargets.traders.flatMap((entry) => {
    const tier = traders[entry.id]?.levels.find((l) => l.level === KAPPA_REWORK.loyaltyTargets.level);
    if (!tier) return [];
    return [
      {
        trader: entry.id,
        name: traders[entry.id]?.name ?? entry.name,
        levelGoal: KAPPA_REWORK.loyaltyTargets.level,
        requiredPlayerLevel: tier.requiredPlayerLevel,
        requiredReputation: tier.requiredReputation,
      },
    ];
  });
  return {
    targets,
    fence: {
      trader: KAPPA_REWORK.fence.id,
      name: KAPPA_REWORK.fence.name,
      reputation: state.traderRep[KAPPA_REWORK.fence.id] ?? 0,
      targetReputation: KAPPA_REWORK.fence.reputation,
    },
  };
}

export function goalsOf(store: ProfileStore): Goal[] {
  const stored = store.getGoals<unknown>();
  const parsed = z.array(GoalSchema).safeParse(stored);
  return parsed.success && parsed.data.length > 0 ? parsed.data : DEFAULT_GOALS;
}

export function weightsOf(store: ProfileStore): PlannerWeights {
  const parsed = WeightsSchema.safeParse(store.getWeights<unknown>());
  return parsed.success ? parsed.data : DEFAULT_WEIGHTS;
}

export function buildPlanBundle(world: LoadedWorld, store: ProfileStore, horizon: number): PlanBundle {
  const started = performance.now();
  const goals = goalsOf(store);
  const weights = weightsOf(store);
  const state = PlayerState.parse(store.toPlayerState());
  const compiled = compileGoals(world, store, goals);
  const goalSet = new Set(compiled.compilation.taskIds);
  const curve = new LevelCurve(world.playerLevels);
  const sim = toSim(state, (l) => curve.xpForLevel(l));
  const loyalty = wantsKappa(goals) ? kappaLoyaltyTargets(world, state) : undefined;
  const objectiveProgress = new Map(
    store
      .getObjectives()
      .map((objective) => [
        objective.objectiveId,
        { count: objective.count, complete: objective.complete },
      ]),
  );
  const evidence = missionEvidence(store.db, world.mapName);
  const calibrationEnabled = effortCalibrationEnabled(store);
  const plan = buildPlan(world.graph, sim, goalSet, curve, {
    horizon,
    weights,
    ...(loyalty ? { loyalty } : {}),
    objectiveProgress,
    effortCalibration: {
      enabled: calibrationEnabled,
      minimumSamples: EFFORT_MINIMUM_SAMPLES,
      objectives: evidence.objectives,
      maps: evidence.maps,
      mapName: world.mapName,
    },
  });

  const foresight: RaidForesight[] = plan.raids.map((raid) => ({
    raidIndex: raid.index,
    warnings: taskExclusivityWarnings(
      world.graph,
      raid.tasks.map((t) => t.id),
      goalSet,
    ),
  }));

  const hash = createHash("sha256")
    .update(JSON.stringify({ goals, weights, goalReceipt: compiled.receipt, plan, foresight, calibrationEnabled, evidence }))
    .digest("hex")
    .slice(0, 16);

  const mapNames: Record<string, string> = { any: "Any map" };
  for (const raid of plan.raids) {
    if (raid.map !== "any") mapNames[raid.map] = world.mapName(raid.map);
    for (const alternative of raid.alternatives ?? []) {
      if (alternative.map !== "any") mapNames[alternative.map] = world.mapName(alternative.map);
    }
  }

  return {
    hash,
    builtAt: new Date().toISOString(),
    buildMs: Math.round(performance.now() - started),
    horizon,
    goals,
    weights,
    goalReceipt: compiled.receipt,
    plan,
    foresight,
    mapNames,
    mission: {
      calibrationEnabled,
      minimumSamples: EFFORT_MINIMUM_SAMPLES,
      evidence,
    },
  };
}

export interface PlanPipelineOptions {
  debounceMs?: number;
  /** called after a debounced rebuild whose hash differs from the previous plan */
  onUpdated?: (bundle: PlanBundle) => void;
}

export class PlanPipeline {
  private readonly cache = new Map<number, PlanBundle>();
  private readonly debounceMs: number;
  private readonly onUpdated: ((bundle: PlanBundle) => void) | undefined;
  private timer: NodeJS.Timeout | null = null;
  private lastHash: string | null = null;
  private unbind: (() => void) | null = null;

  constructor(
    private world: LoadedWorld,
    private store: ProfileStore,
    opts: PlanPipelineOptions = {},
  ) {
    this.debounceMs = opts.debounceMs ?? PLAN_DEBOUNCE_MS;
    this.onUpdated = opts.onUpdated;
  }

  /** Cached plan for a horizon (built on demand — a fresh build stays < 2 s, M3.2). */
  get(horizon: number = DEFAULT_HORIZON): PlanBundle {
    const cached = this.cache.get(horizon);
    if (cached) return cached;
    const bundle = buildPlanBundle(this.world, this.store, horizon);
    this.cache.set(horizon, bundle);
    // Seed the broadcast baseline only when none exists yet (first build after
    // boot/retarget). A read landing INSIDE the debounce window must NOT mark
    // the fresh hash as "seen", or the pending rebuild would compare equal and
    // suppress the plan.updated broadcast to every other WS client.
    if (horizon === DEFAULT_HORIZON && this.lastHash === null) this.lastHash = bundle.hash;
    return bundle;
  }

  /** Subscribe to the store's `state.changed` → debounce → rebuild → plan.updated. */
  bind(): void {
    this.unbindStore();
    const listener = (payload: { reason: string }): void => {
      // watcher cursor writes never emit; metrics writes bypass the emitter —
      // every event that reaches here is a real player-state change.
      void payload;
      this.invalidate();
    };
    this.store.events.on("state.changed", listener);
    this.unbind = () => this.store.events.off("state.changed", listener);
  }

  unbindStore(): void {
    this.unbind?.();
    this.unbind = null;
  }

  /** Drop caches and schedule a debounced rebuild of the default horizon. */
  invalidate(): void {
    this.cache.clear();
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      // The broadcast path is the single owner of lastHash advancement: compare
      // against the last hash seen by a broadcast (or the boot baseline), then
      // record the rebuilt hash so the next cycle diffs against THIS plan.
      try {
        const previous = this.lastHash;
        const bundle = this.get(DEFAULT_HORIZON);
        this.lastHash = bundle.hash;
        if (bundle.hash !== previous) this.onUpdated?.(bundle);
      } catch (err) {
        // a rebuild failure must not crash the process; the next read or
        // state.changed retries with the same inputs surfaced to the caller
        console.error("[plan] debounced rebuild failed:", err);
      }
    }, this.debounceMs);
    this.timer.unref();
  }

  /** Swap the underlying store/world (profile switch); rebinds, clears caches, and resets the broadcast baseline (the next read re-seeds it). */
  retarget(world: LoadedWorld, store: ProfileStore): void {
    this.unbindStore();
    this.world = world;
    this.store = store;
    this.cache.clear();
    this.lastHash = null;
    this.bind();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.unbindStore();
  }
}
