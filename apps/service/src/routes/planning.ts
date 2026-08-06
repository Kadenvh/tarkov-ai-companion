import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  buildAcquisitionPlan,
  applyPreparationState,
  EMPTY_PREPARATION_STATE,
  endingReachability,
  planXpGateStalls,
  resolveGoalTasks,
  taskExclusivityWarnings,
  LevelCurve,
  PlayerState,
  type ForesightFinding,
  type QuartermasterOptions,
  type PreparationState,
} from "@tac/planner";
import {
  DEFAULT_HORIZON,
  EFFORT_MINIMUM_SAMPLES,
  MAX_HORIZON,
  GoalSchema,
  WeightsSchema,
  effortCalibrationEnabled,
  goalsOf,
  weightsOf,
} from "../plan.js";
import { missionEvidence } from "@tac/state-engine";
import { decisionsForReachability, storyProgressOf } from "./core.js";
import type { ServiceRuntime } from "../runtime.js";

/** CONTRACTS §5.2 — planning routes. */

const GoalsBody = z.object({
  goals: z.array(GoalSchema).min(1),
  weights: WeightsSchema.optional(),
});

const OwnedCountSchema = z
  .object({
    total: z.number().int().min(0).max(10_000),
    fir: z.number().int().min(0).max(10_000),
  })
  .refine((value) => value.fir <= value.total, "FIR count cannot exceed total owned");

const PreparationBody = z.object({
  budgetRubles: z.number().int().min(0).max(10_000_000_000).nullable(),
  maxLossRubles: z.number().int().min(0).max(10_000_000_000).nullable(),
  owned: z.record(OwnedCountSchema),
  ready: z.array(z.string().min(1).max(100)).max(10_000),
});

function preparationOf(rt: ServiceRuntime): PreparationState {
  const parsed = PreparationBody.safeParse(rt.store.getPreparation());
  if (!parsed.success) return EMPTY_PREPARATION_STATE;
  const stored = rt.store.getPreparation<{ updatedAt?: unknown }>();
  return {
    schemaVersion: 1,
    ...parsed.data,
    updatedAt: typeof stored?.updatedAt === "string" ? stored.updatedAt : null,
  };
}

const intQuery = (raw: unknown, fallback: number, max: number): number => {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= max ? n : fallback;
};

export function registerPlanningRoutes(app: FastifyInstance, rt: ServiceRuntime): void {
  /** capture-only planes (KORD seasonal) have no world data — planning is parked (SPEC #11) */
  const parkedReply = (reply: { status: (code: number) => { send: (body: unknown) => unknown } }): unknown =>
    reply.status(409).send({
      error: "planning parked",
      reason: "capture-only seasonal profile — raid capture runs, planning resumes on a validated seasonal snapshot",
    });

  app.get("/api/goals", async () => ({
    goals: goalsOf(rt.store),
    weights: weightsOf(rt.store),
    isDefault: rt.store.getGoals() === null,
  }));

  app.post("/api/goals", async (req, reply) => {
    const body = GoalsBody.safeParse(req.body);
    if (!body.success) return reply.status(400).send({ error: body.error.issues[0]?.message ?? "invalid body" });
    rt.store.setGoals(body.data.goals);
    if (body.data.weights) rt.store.setWeights(body.data.weights);
    // setGoals/setWeights emit state.changed -> debounced replan + plan.updated broadcast
    return { ok: true, goals: goalsOf(rt.store), weights: weightsOf(rt.store) };
  });

  // Apply planner weights on their own (no goals required) — the confirm step
  // for a learned-weights proposal (GET /api/agent/propose-weights). setWeights
  // emits state.changed → debounced replan + plan.updated broadcast.
  app.post("/api/weights", async (req, reply) => {
    const body = z.object({ weights: WeightsSchema }).safeParse(req.body);
    if (!body.success) return reply.status(400).send({ error: body.error.issues[0]?.message ?? "invalid body" });
    rt.store.setWeights(body.data.weights);
    return { ok: true, weights: weightsOf(rt.store) };
  });

  app.get("/api/plan", async (req, reply) => {
    if (rt.planningParked) return parkedReply(reply);
    const horizon = intQuery((req.query as Record<string, unknown>)["horizon"], DEFAULT_HORIZON, MAX_HORIZON);
    return rt.planner.get(horizon);
  });

  app.get("/api/mission", async (req, reply) => {
    if (rt.planningParked) return parkedReply(reply);
    return {
      calibrationEnabled: effortCalibrationEnabled(rt.store),
      minimumSamples: EFFORT_MINIMUM_SAMPLES,
      evidence: missionEvidence(rt.store.db, rt.world().mapName),
    };
  });

  app.post("/api/mission/calibration", async (req, reply) => {
    const body = z.object({ enabled: z.boolean() }).safeParse(req.body);
    if (!body.success) return reply.status(400).send({ error: "enabled must be a boolean" });
    rt.store.setMeta("effortCalibrationEnabled", String(body.data.enabled), "mission.calibration");
    return {
      ok: true,
      calibrationEnabled: body.data.enabled,
      minimumSamples: EFFORT_MINIMUM_SAMPLES,
      evidence: missionEvidence(rt.store.db, rt.world().mapName),
    };
  });

  app.get("/api/preparation", async () => preparationOf(rt));

  app.put("/api/preparation", async (req, reply) => {
    const body = PreparationBody.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.issues[0]?.message ?? "invalid preparation" });
    }
    const value: PreparationState = {
      schemaVersion: 1,
      ...body.data,
      ready: [...new Set(body.data.ready)].sort(),
      updatedAt: new Date().toISOString(),
    };
    rt.store.setPreparation(value);
    return value;
  });

  app.get("/api/quartermaster", async (req, reply) => {
    if (rt.planningParked) return parkedReply(reply);
    const raids = intQuery((req.query as Record<string, unknown>)["raids"], 5, MAX_HORIZON);
    const world = rt.world();
    const bundle = rt.planner.get(DEFAULT_HORIZON);
    const state = PlayerState.parse(rt.store.toPlayerState());
    const hideout = rt.store.getHideout();
    const opts: QuartermasterOptions = {
      raids,
      mapName: world.mapName,
      ...(hideout.length > 0
        ? { hideoutLevels: Object.fromEntries(hideout.map((h) => [h.stationId, h.level])) }
        : {}),
    };
    const plan = buildAcquisitionPlan(world.graph, rt.market(), bundle.plan, state, opts);
    return applyPreparationState(plan, preparationOf(rt));
  });

  app.get("/api/foresight", async (req, reply) => {
    if (rt.planningParked) return parkedReply(reply);
    const world = rt.world();
    const goals = goalsOf(rt.store);
    const state = rt.store.toPlayerState();
    const goalSet = resolveGoalTasks(world.graph, goals, {
      completed: new Set(state.completedTasks),
      failed: new Set(state.failedTasks),
    });
    const done = new Set([...state.completedTasks, ...state.failedTasks]);
    const pending = [...goalSet].filter((id) => !done.has(id));

    // XP-gate stalls (M3.4b): project the level curve over the planned horizon
    // and warn where a level-gated goal is reached under-leveled. Reuses the
    // cached plan bundle so this route stays cheap and consistent with /api/plan.
    const bundle = rt.planner.get(DEFAULT_HORIZON);
    const curve = new LevelCurve(world.playerLevels);
    const gateStalls = planXpGateStalls(world.graph, bundle.plan, curve);

    const warnings: ForesightFinding[] = [
      ...taskExclusivityWarnings(world.graph, pending, goalSet),
      ...gateStalls,
    ];

    const dataset = rt.story();
    const progress = storyProgressOf(rt.store);
    const story = dataset
      ? {
          endings: endingReachability(
            dataset.endings.map((e) => e.id),
            decisionsForReachability(dataset),
            progress.decisions,
          ),
          pendingDecisions: dataset.decisions
            .filter((d) => !progress.decisions[d.id])
            .map((d) => ({ id: d.id, chapter: d.chapter, question: d.question, options: d.options })),
        }
      : null;

    return { goals, pendingGoalTasks: pending.length, warnings, story };
  });
}
