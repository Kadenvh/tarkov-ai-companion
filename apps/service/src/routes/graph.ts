import type { FastifyInstance } from "fastify";
import { loadWikiTaskAudit } from "@tac/data-core";
import { compileGoals } from "../goal-receipt.js";
import { goalsOf } from "../plan.js";
import type { ServiceRuntime } from "../runtime.js";
import { buildTaskGraphDetail, buildTaskGraphView } from "../task-graph-view.js";
import { buildMapPreparation } from "../map-preparation.js";

export function registerGraphRoutes(app: FastifyInstance, rt: ServiceRuntime): void {
  app.get("/api/preparation/maps", async () => buildMapPreparation(rt.world(), rt.store));

  app.get("/api/graph/tasks", async (request, reply) => {
    const world = rt.world();
    const query = String((request.query as Record<string, unknown>)["q"] ?? "").trim().toLowerCase();
    if (query) {
      return {
        tasks: Object.values(world.graph.tasks)
          .filter((task) => task.name.toLowerCase().includes(query) || task.id === query)
          .slice(0, 20)
          .map(({ id, name }) => ({ id, name })),
      };
    }
    const goalTaskIds = rt.planningParked
      ? new Set<string>()
      : new Set(compileGoals(world, rt.store, goalsOf(rt.store)).compilation.taskIds);
    const wiki = loadWikiTaskAudit(world.ref.version, world.mode);
    return {
      ...buildTaskGraphView(world, rt.store, goalTaskIds),
      knowledge: {
        snapshotVersion: world.ref.version,
        sessionPlane: rt.plane,
        worldMode: world.mode,
        scopeWarning: rt.planningParked
          ? "Seasonal progress is log-derived against the regular reference world; Seasonal-only task truth is not yet verified."
          : null,
        overlay: {
          applied: world.overlay.applied,
          version: world.overlay.version,
          commit: world.overlay.commit,
          reason: world.overlay.reason ?? null,
        },
        wiki: wiki ? {
          observedAt: wiki.observedAt,
          pages: wiki.summary.pages,
          tasks: wiki.summary.tasks,
          objectiveCoveragePercent: wiki.summary.objectiveCoveragePercent,
          blockerCount: wiki.summary.blockerCount,
          ready: wiki.ready,
        } : null,
      },
      progression: {
        ...rt.progressionStatus(),
        apiAvailable: rt.plane !== "unknown",
        apiUnavailableReason: rt.plane === "unknown"
          ? "Unknown session modes have no safe TarkovTracker token mapping."
          : null,
      },
      lastLogSyncAt: rt.lastSyncAt,
    };
  });

  app.get("/api/graph/tasks/:taskId", async (request, reply) => {
    const taskId = String((request.params as Record<string, unknown>)["taskId"] ?? "");
    const detail = buildTaskGraphDetail(rt.world(), rt.store, taskId);
    return detail ?? reply.status(404).send({ error: `unknown task ${taskId}` });
  });
}
