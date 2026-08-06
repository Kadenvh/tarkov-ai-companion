import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  annotateRaid,
  ledgerCoverage,
  listRaidObservations,
  listRaids,
  reviewRaid,
  setRaidOutcome,
} from "@tac/state-engine";
import {
  survivalByMap,
  survivalByHour,
  survivalByDuration,
  queuePatterns,
  sessionRhythm,
  fleaIncome,
  netWorthEstimate,
  playstyleFingerprint,
  parseGoal,
  netWorthGoal,
  attribution,
  raidHighlights,
  recentHighlights,
} from "@tac/insights";
import type { ServiceRuntime } from "../runtime.js";
import { resolveMapId } from "../map-identity.js";

/**
 * CONTRACTS §5.4 — insights routes (M7), plus the documented fingerprint
 * extension. All read-only over the active profile DB.
 */

export function registerInsightsRoutes(app: FastifyInstance, rt: ServiceRuntime): void {
  const annotation = z.object({
    raidXp: z.number().int().min(0).max(10_000_000).nullable().default(null),
    notes: z.string().trim().max(1000).nullable().default(null),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
    objectivesAdvanced: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  });

  const activePulseSession = () => {
    const lifecycle = rt.store.latestRaidLifecycle();
    if (!lifecycle || lifecycle.event !== "raid.started") return null;
    const { sid, ts } = lifecycle.payload;
    return { sessionKey: sid ?? `start:${ts}`, sid, startedAt: Date.parse(ts) };
  };

  app.get("/api/raid/pulse", async () => {
    const session = activePulseSession();
    return session
      ? { active: true, samples: rt.store.listRaidPulses(session.sessionKey) }
      : { active: false, samples: [] };
  });

  app.post("/api/raid/pulse", async (req, reply) => {
    const body = z.object({ score: z.number().int().min(1).max(5) }).safeParse(req.body);
    if (!body.success) return reply.status(400).send({ error: "score must be an integer from 1 to 5" });
    const session = activePulseSession();
    if (!session) return reply.status(409).send({ error: "no raid is currently active" });
    const elapsedSec = Math.max(0, Math.round((Date.now() - session.startedAt) / 1000));
    const sample = rt.store.recordRaidPulse({ ...session, score: body.data.score, elapsedSec });
    return { ok: true, sample, samples: rt.store.listRaidPulses(session.sessionKey) };
  });

  app.get("/api/ledger", async (req) => {
    const parsed = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) }).safeParse(req.query);
    const limit = parsed.success ? parsed.data.limit : 100;
    const world = rt.world();
    const observations = listRaidObservations(rt.store.db, { limit }).map((raid) => {
      const mapId = resolveMapId(world, raid.map);
      return {
        ...raid,
        plan: raid.plan ? {
          ...raid.plan,
          tasks: raid.plan.tasks.map((plannedTask) => {
          const task = world.graph.tasks[plannedTask.taskId];
            return {
              ...plannedTask,
              targets: plannedTask.targets.filter((target) => {
                const objective = task?.objectives.find((candidate) => candidate.id === target.objectiveId);
                return !objective?.maps?.length || !mapId || objective.maps.includes(mapId);
              }),
            };
          }),
        } : null,
      };
    });
    return {
      schemaVersion: 1,
      coverage: ledgerCoverage(rt.store.db),
      observations,
      tags: [...new Set(observations.flatMap((raid) => raid.annotation?.tags ?? []))].sort(),
    };
  });

  app.put("/api/ledger/:raidId/annotation", async (req, reply) => {
    const params = z.object({ raidId: z.coerce.number().int().positive() }).safeParse(req.params);
    const body = annotation.safeParse(req.body);
    if (!params.success || !body.success) return reply.status(400).send({ error: "invalid raid annotation" });
    const observation = annotateRaid(rt.store.db, params.data.raidId, body.data);
    if (!observation) return reply.status(404).send({ error: "raid not found" });
    rt.store.events.emit("state.changed", { reason: "raid.annotation", ts: new Date().toISOString() });
    return { ok: true, observation, coverage: ledgerCoverage(rt.store.db) };
  });

  app.put("/api/ledger/:raidId/review", async (req, reply) => {
    const params = z.object({ raidId: z.coerce.number().int().positive() }).safeParse(req.params);
    const body = annotation.extend({
      outcome: z.enum(["survived", "died", "unknown"]),
      durationSec: z.number().min(0).max(24 * 60 * 60).nullable().default(null),
    }).safeParse(req.body);
    if (!params.success || !body.success) return reply.status(400).send({ error: "invalid raid review" });
    const observation = reviewRaid(rt.store.db, params.data.raidId, body.data);
    if (!observation) return reply.status(404).send({ error: "raid not found" });
    rt.store.events.emit("state.changed", { reason: "raid.review", ts: new Date().toISOString() });
    return { ok: true, observation, coverage: ledgerCoverage(rt.store.db) };
  });

  app.post("/api/insights/raids/:raidId/outcome", async (req, reply) => {
    const params = z.object({ raidId: z.coerce.number().int().positive() }).safeParse(req.params);
    const body = z.object({ outcome: z.enum(["survived", "died", "unknown"]) }).safeParse(req.body);
    if (!params.success || !body.success) return reply.status(400).send({ error: "invalid raid outcome" });
    if (!setRaidOutcome(rt.store.db, params.data.raidId, body.data.outcome)) {
      return reply.status(404).send({ error: "raid not found" });
    }
    rt.store.events.emit("state.changed", { reason: "raid.outcome", ts: new Date().toISOString() });
    return { ok: true, raid: listRaids(rt.store.db).find((raid) => raid.id === params.data.raidId) };
  });

  app.get("/api/insights/raids", async () => {
    const db = rt.store.db;
    return {
      survivalByMap: survivalByMap(db),
      survivalByHour: survivalByHour(db),
      survivalByDuration: survivalByDuration(db),
      queues: queuePatterns(db),
      rhythm: sessionRhythm(db),
    };
  });

  app.get("/api/insights/economy", async () => {
    const db = rt.store.db;
    return {
      daily: fleaIncome(db, "daily"),
      weekly: fleaIncome(db, "weekly"),
      netWorth: netWorthEstimate(db),
    };
  });

  // Documented extension (SPEC-6): M7.3 playstyle fingerprint (feeds agent M4.5).
  app.get("/api/insights/fingerprint", async () => playstyleFingerprint(rt.store.db));

  // M7.4 — net-worth trajectory + goal-ETA. `?goal=rubles:5e7 | level:40 | kappa | tasks:150`.
  app.get("/api/insights/networth", async (req) => {
    const raw = (req.query as Record<string, unknown>)["goal"];
    // kappa counts are versioned snapshot facts (M1.6) — derive, never hardcode
    const kappaTarget = Object.values(rt.world().graph.tasks).filter((t) => t.kappaRequired).length;
    const goal = parseGoal(typeof raw === "string" ? raw : null, kappaTarget);
    return netWorthGoal(rt.store.db, { goal });
  });

  // M6.3 — config <-> outcome attribution (settings-hash change vs survival/FPS).
  app.get("/api/insights/attribution", async () => attribution(rt.store.db));

  // M7.5 — highlight-index. `?raidId=` for one raid; otherwise recent raids.
  app.get("/api/insights/highlights", async (req) => {
    const raw = (req.query as Record<string, unknown>)["raidId"];
    if (raw !== undefined) {
      const raidId = Number(raw);
      if (!Number.isFinite(raidId)) return { error: "raidId must be a number" };
      return { raid: raidHighlights(rt.store.db, raidId) };
    }
    const limitRaw = (req.query as Record<string, unknown>)["limit"];
    const limit = Number.isFinite(Number(limitRaw)) ? Number(limitRaw) : 10;
    return { raids: recentHighlights(rt.store.db, limit) };
  });
}
