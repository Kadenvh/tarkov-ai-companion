import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { endingReachability, evaluateStoryState } from "@tac/planner";
import { addCalibration, estimateXp, estimateLevelBand, worldXpSource } from "@tac/state-engine";
import type { StoryDataset } from "@tac/data-core";
import { saveConfig } from "../config.js";
import { tokenPlaneMismatch, UnknownProfileError, type ServiceRuntime } from "../runtime.js";
import { StoryProgressBody, storyProgressOf, type StoryProgress } from "../story-progress.js";

/** CONTRACTS §5.1 — core routes, plus the documented story-progress extension. */

const SelectBody = z.object({ profileKey: z.string() });

const ManualBody = z.object({
  level: z.number().int().min(1).max(79).optional(),
  faction: z.enum(["USEC", "BEAR"]).optional(),
  prestige: z.number().int().min(0).max(6).optional(),
  /** station id -> built level */
  hideout: z.record(z.string(), z.number().int().min(0)).optional(),
  /** trader id -> { level?, rep? } */
  traders: z
    .record(z.string(), z.object({ level: z.number().int().min(1).optional(), rep: z.number().optional() }))
    .optional(),
  /** task id -> { complete?, failed? } */
  tasks: z
    .record(z.string(), z.object({ complete: z.boolean().optional(), failed: z.boolean().optional() }))
    .optional(),
});

const ImportBody = z.object({ token: z.string().min(1) });

/**
 * Bridge the story dataset's decision shape (zod-optional fields are
 * `T | undefined` under exactOptionalPropertyTypes) to the planner's
 * `StoryDecisionLike` input, which uses plain optional properties.
 */
export function decisionsForReachability(dataset: StoryDataset) {
  return dataset.decisions.map((d) => ({
    id: d.id,
    options: d.options.map((o) => ({
      id: o.id,
      effects: {
        ...(o.effects.locksEndings !== undefined ? { locksEndings: o.effects.locksEndings } : {}),
        ...(o.effects.setsOnlyEnding !== undefined ? { setsOnlyEnding: o.effects.setsOnlyEnding } : {}),
      },
    })),
  }));
}

export function chapterStatuses(dataset: StoryDataset, progress: StoryProgress) {
  return evaluateStoryState(dataset, progress).chapters;
}

export function registerCoreRoutes(app: FastifyInstance, rt: ServiceRuntime): void {
  app.get("/api/health", async () => {
    const gameVersion = rt.gameVersion();
    const snapshotVersion = rt.snapshotVersion();
    return {
      ok: true,
      version: rt.version,
      snapshotVersion,
      profileKey: rt.store.profileKey,
      // the active profile's isolated session/world plane
      gameMode: rt.plane,
      planning: rt.planningParked ? "parked" : "active",
      // M8.2 patch sentinel: mismatch between the installed game and the data snapshot
      gameVersion,
      patchDetected: gameVersion !== null && gameVersion !== snapshotVersion,
      progression: rt.progressionStatus(),
    };
  });

  app.get("/api/profiles", async () => ({
    profiles: rt.config.profiles,
    activeProfile: rt.config.activeProfile,
  }));

  app.post("/api/profiles/select", async (req, reply) => {
    const body = SelectBody.safeParse(req.body);
    if (!body.success) return reply.status(400).send({ error: body.error.issues[0]?.message ?? "invalid body" });
    try {
      const entry = await rt.selectProfile(body.data.profileKey);
      return { ok: true, profileKey: entry.key, gameMode: entry.gameMode };
    } catch (err) {
      if (err instanceof UnknownProfileError) return reply.status(404).send({ error: err.message });
      throw err;
    }
  });

  app.get("/api/state", async () => {
    const store = rt.store;
    const world = rt.world();
    const estimate = estimateXp(store, worldXpSource(world));
    const tasks = store.getTasks();
    return {
      profileKey: store.profileKey,
      gameMode: store.gameMode,
      level: store.level,
      faction: store.faction,
      prestige: store.prestige,
      progressEpoch: store.progressEpoch,
      xp: { ...estimate, levelBand: estimateLevelBand(estimate, worldXpSource(world)) },
      tasks,
      objectives: store.getObjectives(),
      hideout: store.getHideout(),
      traders: store.getTraders(),
      raidLifecycle: store.latestRaidLifecycle(),
      counts: {
        tasksCompleted: tasks.filter((t) => t.complete).length,
        tasksFailed: tasks.filter((t) => t.failed && !t.complete).length,
      },
    };
  });

  app.get("/api/state/progression-status", async () => rt.progressionStatus());

  app.post("/api/state/manual", async (req, reply) => {
    const body = ManualBody.safeParse(req.body);
    if (!body.success) return reply.status(400).send({ error: body.error.issues[0]?.message ?? "invalid body" });
    const store = rt.store;
    const patch = body.data;
    if (patch.level !== undefined) {
      store.setLevel(patch.level);
      // a user-stated level is an XP calibration anchor (M2.5/M2.6)
      addCalibration(store, "level", patch.level);
    }
    if (patch.faction !== undefined) store.setFaction(patch.faction);
    if (patch.prestige !== undefined) store.setPrestige(patch.prestige);
    for (const [stationId, level] of Object.entries(patch.hideout ?? {})) store.setHideoutLevel(stationId, level);
    for (const [traderId, t] of Object.entries(patch.traders ?? {})) {
      store.setTraderState(traderId, {
        ...(t.level !== undefined ? { level: t.level } : {}),
        ...(t.rep !== undefined ? { rep: t.rep } : {}),
      });
    }
    for (const [taskId, t] of Object.entries(patch.tasks ?? {})) {
      store.setTaskState(taskId, {
        ...(t.complete !== undefined ? { complete: t.complete } : {}),
        ...(t.failed !== undefined ? { failed: t.failed } : {}),
      });
    }
    return { ok: true, level: store.level, faction: store.faction, prestige: store.prestige };
  });

  // Connect a token, then pull the first sync. Folds into the single sync path
  // (M10 progress-read source → change-aware mapper) rather than fetching itself.
  app.post("/api/state/import/tarkovtracker", async (req, reply) => {
    const body = ImportBody.safeParse(req.body);
    if (!body.success) return reply.status(400).send({ error: body.error.issues[0]?.message ?? "invalid body" });

    const mismatch = tokenPlaneMismatch(body.data.token, rt.plane);
    if (mismatch) {
      return reply.status(409).send({ error: "token does not match the active profile", reason: mismatch });
    }
    rt.setTrackerToken(body.data.token);
    saveConfig(rt.config, rt.dataDir);
    rt.rebuildSources(); // the read feed must authenticate with the NEW token
    rt.restartTrackerSync(); // scheduled read feed from now on (SPEC-8)

    const result = await rt.syncTarkovTracker();
    if (!result.ok) {
      if (result.reason === "token-plane-mismatch") {
        return reply.status(409).send({
          error: "progression import unavailable for this profile",
          reason: result.error,
        });
      }
      if (result.reason === "unauthorized") {
        return reply.status(401).send({ error: "TarkovTracker rejected the token (401)" });
      }
      if (result.reason === "quota-exhausted") {
        return reply.status(429).send({ error: "TarkovTracker read quota exhausted", ...(result.quota ? { quota: result.quota } : {}) });
      }
      return reply.status(502).send({ error: result.error ?? "TarkovTracker API unreachable" });
    }
    const progress = result.progress;
    return {
      ok: true,
      tasks: progress?.tasksProgress?.length ?? 0,
      objectives: progress?.taskObjectivesProgress?.length ?? 0,
      hideoutModules: progress?.hideoutModulesProgress?.length ?? 0,
      level: progress?.playerLevel ?? null,
      applied: result.applied,
    };
  });

  // On-demand read sync (SPEC-8): pull the latest progress FROM TarkovTracker
  // into the local store. Read-only; 409 when no token is connected.
  // Explicitly apply a quarantined backward-moving read (see findRegressions).
  // Separate route so a regression can never be applied by an ordinary sync.
  app.post("/api/state/progression/regression/apply", async (_req, reply) => {
    if (!rt.trackerToken()) {
      return reply.status(409).send({ error: "TarkovTracker not connected — add a token in Settings" });
    }
    const result = await rt.syncTarkovTracker({ acceptRegressions: true });
    if (!result.ok) return reply.status(502).send({ error: result.error ?? "sync failed", reason: result.reason });
    return { ok: true, applied: result.applied, reconciliation: result.reconciliation };
  });

  // Discard it instead: local state stands and the hold is cleared.
  app.post("/api/state/progression/regression/reject", async () => ({
    ok: true,
    cleared: rt.rejectPendingRegression(),
  }));

  app.post("/api/state/sync/tarkovtracker", async (_req, reply) => {
    if (!rt.trackerToken()) {
      return reply.status(409).send({ error: "TarkovTracker not connected — add a token in Settings" });
    }
    const result = await rt.syncTarkovTracker();
    if (result.reason === "regression-quarantined") {
      // 409: the read succeeded but was deliberately not applied.
      return reply.status(409).send({
        error: "progression regression quarantined",
        reason:
          "TarkovTracker reports less progress than local state — nothing was applied. Review, then apply or reject explicitly.",
        reconciliation: result.reconciliation,
      });
    }
    if (!result.ok) {
      if (result.reason === "token-plane-mismatch") {
        return reply.status(409).send({
          error: "progression sync unavailable for this profile",
          reason: result.error,
        });
      }
      if (result.reason === "unauthorized") {
        return reply.status(401).send({ error: "TarkovTracker rejected the token (401)" });
      }
      if (result.reason === "quota-exhausted" || result.reason === "quota-low") {
        return reply
          .status(429)
          .send({ error: "TarkovTracker read quota exhausted", ...(result.quota ? { quota: result.quota } : {}) });
      }
      return reply.status(502).send({ error: result.error ?? "TarkovTracker sync failed" });
    }
    return {
      ok: true,
      applied: result.applied,
      changed: result.changed,
      fromCache: result.fromCache ?? false,
      ...(result.quota ? { quota: result.quota } : {}),
      reconciliation: result.reconciliation,
    };
  });

  // On-demand log pull (two-PC pull model). Drives ONE watcher cycle over the
  // configured logs dir (e.g. hero's Tailscale-shared Logs) — cursor-based, so
  // only new lines are ingested, and nothing polls in the background. Wired to
  // the UI "Sync logs" button and a Stream Deck key.
  app.post("/api/sync", async () => {
    const summary = rt.syncOnce();
    return { ok: true, lastSyncAt: rt.lastSyncAt, logsDir: rt.logsDir(), ...summary };
  });

  app.get("/api/story", async (_req, reply) => {
    const dataset = rt.story();
    if (!dataset) return reply.status(404).send({ error: "story dataset not found (data/story/story.json)" });
    const progress = storyProgressOf(rt.store);
    const evaluation = evaluateStoryState(dataset, progress, rt.world().storyEvidence);
    return {
      dataset,
      player: {
        ...evaluation,
        decisions: progress.decisions,
        stages: progress.stages,
        endings: endingReachability(
          dataset.endings.map((e) => e.id),
          decisionsForReachability(dataset),
          progress.decisions,
        ),
      },
    };
  });

  // Documented extension (SPEC-6): persist story tracker progress (web Goals view).
  app.post("/api/story/progress", async (req, reply) => {
    const body = StoryProgressBody.safeParse(req.body);
    if (!body.success) return reply.status(400).send({ error: body.error.issues[0]?.message ?? "invalid body" });
    const current = body.data.reset ? { stages: {}, decisions: {} } : storyProgressOf(rt.store);
    const next: StoryProgress = {
      stages: { ...current.stages, ...(body.data.stages ?? {}) },
      decisions: { ...current.decisions, ...(body.data.decisions ?? {}) },
    };
    const dataset = rt.story();
    if (!dataset) return reply.status(404).send({ error: "story dataset not found" });
    const evaluation = evaluateStoryState(dataset, next, rt.world().storyEvidence);
    if (evaluation.invalidStageIds.length > 0 || evaluation.invalidDecisions.length > 0) {
      return reply.status(400).send({
        error: "story progress contains unknown canonical ids",
        invalidStageIds: evaluation.invalidStageIds,
        invalidDecisions: evaluation.invalidDecisions,
      });
    }
    rt.store.setStoryProgress(next, body.data.reset ? "manual-reset" : "manual-update");
    return { ok: true, ...next, evaluation };
  });

  app.get("/api/story/history", async () => ({
    history: rt.store.listStoryProgressHistory<StoryProgress>(50),
  }));

  app.get("/api/graph/summary", async () => {
    const graph = rt.world().graph;
    const tasks = Object.values(graph.tasks);
    const completed = new Set(
      rt.store
        .getTasks()
        .filter((t) => t.complete)
        .map((t) => t.taskId),
    );
    const kappa = tasks.filter((t) => t.kappaRequired);
    const lightkeeper = tasks.filter((t) => t.lightkeeperRequired);
    return {
      totalTasks: tasks.length,
      completedTasks: tasks.filter((t) => completed.has(t.id)).length,
      kappa: { required: kappa.length, remaining: kappa.filter((t) => !completed.has(t.id)).length },
      lightkeeper: {
        required: lightkeeper.length,
        remaining: lightkeeper.filter((t) => !completed.has(t.id)).length,
      },
      snapshotVersion: rt.snapshotVersion(),
    };
  });
}
