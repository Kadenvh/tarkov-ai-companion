import type { TaskGraph, Task } from "@tac/data-core";
import type { LevelCurve } from "./levels.js";
import type { SimState } from "./state.js";
import { availableTasks, blockedOnlyByLevel } from "./availability.js";
import {
  analyzeTaskEffort,
  type EffortCalibration,
  type ObjectiveProgress,
  type ProgressTarget,
  type TaskEffort,
} from "./effort.js";

/**
 * Raid Director (M3.2) — greedy + criticality solver that produces per-raid
 * task batches, not a flat sorted list. Nobody in the ecosystem ships this.
 *
 * Task classes (from objective types, since `map: null` != "no raid"):
 *   - free    : no in-raid objective (trader hand-ins, gunsmith, skill/rep) -> drained between raids
 *   - anyMap  : in-raid objective but no pinned map (kill/find "any location") -> fold into any raid as fillers
 *   - pinned  : in-raid objective on a specific map -> the batch anchor
 *
 * Each iteration: drain free tasks (they cascade unlocks), then pick the map
 * whose (pinned batch + best anyMap fillers) maximizes value/cost, simulate
 * completing it (XP -> level -> new unlocks), repeat over a rolling horizon.
 */

const IN_RAID_OBJECTIVE_TYPES = new Set([
  "visit", "shoot", "extract", "findQuestItem", "findItem",
  "plantItem", "plantQuestItem", "mark", "useItem",
]);

export function requiresRaid(task: Task): boolean {
  return task.objectives.some((o) => IN_RAID_OBJECTIVE_TYPES.has(o.type));
}

export interface PlannerWeights {
  task: number;
  xp: number;
  criticality: number;
}

export const DEFAULT_WEIGHTS: PlannerWeights = { task: 1, xp: 0.15, criticality: 0.4 };

export interface TaskValueReceipt {
  total: number;
  effortAdjusted: number;
  components: {
    completion: number;
    experience: number;
    progression: number;
  };
  experience: number;
  downstreamGoalTasks: number;
  directUnlocks: { id: string; name: string }[];
  requiredFor: ("goal-path" | "kappa" | "lightkeeper")[];
}

export interface PlannedRaid {
  index: number;
  map: string; // map id, or "any" for a filler-only raid
  tasks: {
    id: string;
    name: string;
    anyMap: boolean;
    reasons: string[];
    intent: "complete" | "progress";
    estimatedRaids: number;
    targets: ProgressTarget[];
    feasibility?: TaskEffort["feasibility"];
    value: TaskValueReceipt;
  }[];
  levelBefore: number;
  levelAfter: number;
  score: number;
  mapOpportunity: {
    compatibleTasks: number;
    pinnedTasks: number;
    anyMapTasks: number;
  };
  routeValue: RouteValueReceipt;
  alternatives?: PlanAlternative[];
}

export interface RouteValueReceipt {
  immediate: number;
  followOn: number;
  total: number;
  lookaheadDiscount: number;
  newlyAvailableTasks: { id: string; name: string; map: string | null }[];
  freeTasksUnlocked: { id: string; name: string }[];
}

export interface PlanAlternative {
  map: string;
  tasks: { id: string; name: string }[];
  score: number;
  scoreDeltaPct: number;
  estimatedRaids: number;
  expectedRaidsSaved: number;
  reasons: string[];
}

export interface Plan {
  raids: PlannedRaid[];
  freeTasksCompleted: { id: string; name: string }[];
  goalTaskCount: number;
  remainingGoalTasks: number;
  levelStalls: { taskId: string; name: string; requiredLevel: number }[];
  reachedLevel: number;
  route: {
    immediateUtility: number;
    lookaheadUtility: number;
    totalUtility: number;
    mapSequence: string[];
    unlocks: { raidIndex: number; tasks: RouteValueReceipt["newlyAvailableTasks"] }[];
    levelThresholds: {
      taskId: string;
      name: string;
      requiredLevel: number;
      status: "cleared" | "blocked";
      raidIndex: number | null;
    }[];
  };
}

const RAID_OVERHEAD = 1;
const MAX_BATCH = 8;
const ANY = "any";
const LOOKAHEAD_DISCOUNT = 0.5;

function xpOf(task: Task): number {
  return typeof task.experience === "number" ? task.experience : 0;
}

/** For each goal task, how many goal tasks lie downstream via progression edges (memoized). */
function computeCriticality(graph: TaskGraph, goalSet: Set<string>): Map<string, number> {
  const memo = new Map<string, Set<string>>();
  const visiting = new Set<string>();
  const downstream = (id: string): Set<string> => {
    const cached = memo.get(id);
    if (cached) return cached;
    if (visiting.has(id)) return new Set();
    visiting.add(id);
    const acc = new Set<string>();
    for (const next of graph.unlocks.get(id) ?? []) {
      if (goalSet.has(next)) acc.add(next);
      for (const d of downstream(next)) acc.add(d);
    }
    visiting.delete(id);
    memo.set(id, acc);
    return acc;
  };
  const out = new Map<string, number>();
  for (const id of goalSet) out.set(id, downstream(id).size);
  return out;
}

export function buildPlan(
  graph: TaskGraph,
  startSim: SimState,
  goalSet: Set<string>,
  curve: LevelCurve,
  opts: {
    horizon?: number;
    weights?: PlannerWeights;
    objectiveProgress?: ReadonlyMap<string, ObjectiveProgress>;
    effortCalibration?: EffortCalibration;
  } = {},
): Plan {
  const horizon = opts.horizon ?? 10;
  const weights = opts.weights ?? DEFAULT_WEIGHTS;
  const criticality = computeCriticality(graph, goalSet);
  const objectiveProgress = opts.objectiveProgress ?? new Map();
  const effortCalibration = opts.effortCalibration;

  const sim: SimState = {
    ...startSim,
    completed: new Set(startSim.completed),
    failed: new Set(startSim.failed),
  };

  const raids: PlannedRaid[] = [];
  const freeTasksCompleted: { id: string; name: string }[] = [];
  let credibleXp = sim.xp;
  let credibleLevel = sim.level;
  const startingCredibleLevel = credibleLevel;

  const taskValue = (id: string): number => {
    const t = graph.tasks[id]!;
    return weights.task + weights.xp * (xpOf(t) / 1000) + weights.criticality * (criticality.get(id) ?? 0);
  };

  const valueReceipt = (id: string, estimatedRaids: number): TaskValueReceipt => {
    const task = graph.tasks[id]!;
    const experience = xpOf(task);
    const components = {
      completion: weights.task,
      experience: weights.xp * (experience / 1000),
      progression: weights.criticality * (criticality.get(id) ?? 0),
    };
    const total = components.completion + components.experience + components.progression;
    const requiredFor: TaskValueReceipt["requiredFor"] = ["goal-path"];
    if (task.kappaRequired) requiredFor.push("kappa");
    if (task.lightkeeperRequired) requiredFor.push("lightkeeper");
    const directUnlocks = (graph.unlocks.get(id) ?? [])
      .filter((next) => goalSet.has(next))
      .map((next) => ({ id: next, name: graph.tasks[next]?.name ?? next }));
    return {
      total: Number(total.toFixed(3)),
      effortAdjusted: Number((total / Math.max(1, estimatedRaids)).toFixed(3)),
      components: {
        completion: Number(components.completion.toFixed(3)),
        experience: Number(components.experience.toFixed(3)),
        progression: Number(components.progression.toFixed(3)),
      },
      experience,
      downstreamGoalTasks: criticality.get(id) ?? 0,
      directUnlocks,
      requiredFor,
    };
  };

  const objectiveMaps = (id: string): string[] => graph.tasks[id]!.objectives.flatMap((objective) => objective.maps ?? []);
  const worksOnMap = (id: string, map: string): boolean => {
    const task = graph.tasks[id]!;
    if (task.map) return task.map === map;
    const mapped = objectiveMaps(id);
    return mapped.length === 0 || mapped.includes(map);
  };

  const completeOn = (state: SimState, id: string): void => {
    state.completed.add(id);
    state.xp += xpOf(graph.tasks[id]!);
    for (const failed of graph.fails.get(id) ?? []) if (!state.completed.has(failed)) state.failed.add(failed);
    state.level = curve.levelForXp(state.xp);
  };

  const completeTask = (id: string): void => completeOn(sim, id);

  const reasonsFor = (id: string): string[] => {
    const t = graph.tasks[id]!;
    const crit = criticality.get(id) ?? 0;
    const r: string[] = [];
    if (t.kappaRequired) r.push("Kappa-required");
    if (t.lightkeeperRequired) r.push("Lightkeeper-required");
    if (crit > 0) r.push(`unlocks ${crit} goal task${crit === 1 ? "" : "s"}`);
    if (xpOf(t) >= 10000) r.push(`${Math.round(xpOf(t) / 1000)}k XP`);
    return r;
  };

  const drainFreeTasks = (): void => {
    let changed = true;
    while (changed) {
      changed = false;
      for (const id of availableTasks(graph, sim, goalSet)) {
        if (!requiresRaid(graph.tasks[id]!)) {
          completeTask(id);
          // no-raid hand-ins complete with certainty — their XP is credible
          credibleXp += xpOf(graph.tasks[id]!);
          freeTasksCompleted.push({ id, name: graph.tasks[id]!.name });
          changed = true;
        }
      }
    }
    credibleLevel = curve.levelForXp(credibleXp);
  };

  interface Candidate {
    map: string;
    batch: string[];
    score: number;
    opportunity: PlannedRaid["mapOpportunity"];
  }

  const candidatesFor = (state: SimState): Candidate[] => {
    const availRaid = availableTasks(graph, state, goalSet).filter((id) => requiresRaid(graph.tasks[id]!));
    const anyMap = availRaid.filter((id) => !graph.tasks[id]!.map);
    const pinnedByMap = new Map<string, string[]>();
    for (const id of availRaid) {
      const map = graph.tasks[id]!.map;
      if (map) (pinnedByMap.get(map) ?? pinnedByMap.set(map, []).get(map)!).push(id);
    }

    const candidates: Candidate[] = [];
    const consider = (map: string, pinned: string[]): void => {
      const compatible = map === ANY ? anyMap : anyMap.filter((id) => worksOnMap(id, map));
      const eligible = [...pinned, ...compatible];
      const utility = (id: string): number => {
        const effort = analyzeTaskEffort(graph.tasks[id]!, objectiveProgress, effortCalibration, map);
        return taskValue(id) / Math.max(1, effort.estimatedRaids);
      };
      const batch = eligible.sort((a, b) => utility(b) - utility(a)).slice(0, MAX_BATCH);
      candidates.push({
        map,
        batch,
        score: batch.reduce((sum, id) => sum + utility(id), 0) / RAID_OVERHEAD,
        opportunity: {
          compatibleTasks: eligible.length,
          pinnedTasks: pinned.length,
          anyMapTasks: compatible.length,
        },
      });
    };
    for (const [map, pinned] of pinnedByMap) consider(map, pinned);
    if (pinnedByMap.size === 0 && anyMap.length > 0) {
      const mapped = new Set(anyMap.flatMap(objectiveMaps));
      if (mapped.size > 0) for (const map of mapped) consider(map, []);
      else consider(ANY, []);
    }
    return candidates;
  };

  const projectCandidate = (candidate: Candidate): RouteValueReceipt => {
    const trial: SimState = {
      ...sim,
      completed: new Set(sim.completed),
      failed: new Set(sim.failed),
    };
    const availableBefore = new Set(availableTasks(graph, trial, goalSet));
    for (const id of candidate.batch) completeOn(trial, id);
    const freeTasksUnlocked: { id: string; name: string }[] = [];
    let changed = true;
    while (changed) {
      changed = false;
      for (const id of availableTasks(graph, trial, goalSet)) {
        if (requiresRaid(graph.tasks[id]!)) continue;
        completeOn(trial, id);
        freeTasksUnlocked.push({ id, name: graph.tasks[id]!.name });
        changed = true;
      }
    }
    const newlyAvailableTasks = availableTasks(graph, trial, goalSet)
      .filter((id) => requiresRaid(graph.tasks[id]!) && !availableBefore.has(id))
      .map((id) => ({ id, name: graph.tasks[id]!.name, map: graph.tasks[id]!.map ?? null }));
    const followOn = Math.max(0, ...candidatesFor(trial).map((next) => next.score));
    const immediateReceipt = Number(candidate.score.toFixed(3));
    const followOnReceipt = Number(followOn.toFixed(3));
    return {
      immediate: immediateReceipt,
      followOn: followOnReceipt,
      total: Number((immediateReceipt + LOOKAHEAD_DISCOUNT * followOnReceipt).toFixed(3)),
      lookaheadDiscount: LOOKAHEAD_DISCOUNT,
      newlyAvailableTasks,
      freeTasksUnlocked,
    };
  };

  for (let i = 0; i < horizon; i++) {
    drainFreeTasks();
    const ranked = candidatesFor(sim)
      .map((candidate) => ({ candidate, routeValue: projectCandidate(candidate) }))
      .sort((a, b) => b.routeValue.total - a.routeValue.total || a.candidate.map.localeCompare(b.candidate.map));
    const selected = ranked[0];
    const chosen = selected?.candidate;
    if (!chosen) break;
    const routeValue = selected.routeValue;
    const levelBefore = credibleLevel;
    const tasksOut = chosen.batch.map((id) => {
      const task = graph.tasks[id]!;
      const effort = analyzeTaskEffort(task, objectiveProgress, effortCalibration, chosen.map);
      return {
        id,
        name: task.name,
        anyMap: !task.map,
        reasons: reasonsFor(id),
        ...effort,
        value: valueReceipt(id, effort.estimatedRaids),
      };
    });
    const chosenEstimatedRaids = Math.max(1, ...tasksOut.map((task) => task.estimatedRaids));
    const alternatives = ranked.slice(1, 3).map(({ candidate, routeValue: alternativeRoute }): PlanAlternative => {
      const taskEfforts = candidate.batch.map((id) => ({
        id,
        name: graph.tasks[id]!.name,
        effort: analyzeTaskEffort(graph.tasks[id]!, objectiveProgress, effortCalibration, candidate.map),
      }));
      const estimatedRaids = Math.max(1, ...taskEfforts.map((task) => task.effort.estimatedRaids));
      const scoreDeltaPct = routeValue.total === 0
        ? 0
        : Math.max(0, Math.round(((routeValue.total - alternativeRoute.total) / routeValue.total) * 100));
      return {
        map: candidate.map,
        tasks: taskEfforts.map(({ id, name }) => ({ id, name })),
        score: alternativeRoute.total,
        scoreDeltaPct,
        estimatedRaids,
        expectedRaidsSaved: Math.max(0, estimatedRaids - chosenEstimatedRaids),
        reasons: [
          `${candidate.batch.length} compatible objective${candidate.batch.length === 1 ? "" : "s"}`,
          scoreDeltaPct > 0 ? `${scoreDeltaPct}% lower route utility` : "near-tied route utility",
        ],
      };
    });
    for (const id of chosen.batch) completeTask(id);
    for (const task of tasksOut) {
      if (task.intent === "complete") credibleXp += xpOf(graph.tasks[task.id]!);
    }
    credibleLevel = curve.levelForXp(credibleXp);

    raids.push({
      index: i + 1,
      map: chosen.map,
      tasks: tasksOut,
      levelBefore,
      levelAfter: credibleLevel,
      score: routeValue.total,
      mapOpportunity: chosen.opportunity,
      routeValue,
      alternatives,
    });
  }

  drainFreeTasks();

  const levelStalls = [...goalSet]
    .filter((id) => blockedOnlyByLevel(graph, sim, id))
    .map((id) => ({ taskId: id, name: graph.tasks[id]!.name, requiredLevel: graph.tasks[id]!.minPlayerLevel ?? 0 }))
    .sort((a, b) => a.requiredLevel - b.requiredLevel);

  const levelThresholds: Plan["route"]["levelThresholds"] = [...goalSet]
    .map((id) => graph.tasks[id]!)
    .filter((task) => (task.minPlayerLevel ?? 0) > startingCredibleLevel)
    .map((task) => {
      const requiredLevel = task.minPlayerLevel ?? 0;
      const raid = raids.find((planned) => planned.levelAfter >= requiredLevel);
      return {
        taskId: task.id,
        name: task.name,
        requiredLevel,
        status: raid ? "cleared" as const : "blocked" as const,
        raidIndex: raid?.index ?? null,
      };
    })
    .filter((threshold) => threshold.status === "cleared" || levelStalls.some((stall) => stall.taskId === threshold.taskId))
    .sort((a, b) => a.requiredLevel - b.requiredLevel || a.name.localeCompare(b.name));
  const immediateUtility = raids.reduce((sum, raid) => sum + raid.routeValue.immediate, 0);
  const lookaheadUtility = raids.reduce(
    (sum, raid) => sum + raid.routeValue.lookaheadDiscount * raid.routeValue.followOn,
    0,
  );
  const immediateUtilityReceipt = Number(immediateUtility.toFixed(3));
  const lookaheadUtilityReceipt = Number(lookaheadUtility.toFixed(3));

  return {
    raids,
    freeTasksCompleted,
    goalTaskCount: goalSet.size,
    remainingGoalTasks: [...goalSet].filter((id) => !sim.completed.has(id)).length,
    levelStalls,
    reachedLevel: credibleLevel,
    route: {
      immediateUtility: immediateUtilityReceipt,
      lookaheadUtility: lookaheadUtilityReceipt,
      totalUtility: Number((immediateUtilityReceipt + lookaheadUtilityReceipt).toFixed(3)),
      mapSequence: raids.map((raid) => raid.map),
      unlocks: raids
        .filter((raid) => raid.routeValue.newlyAvailableTasks.length > 0)
        .map((raid) => ({ raidIndex: raid.index, tasks: raid.routeValue.newlyAvailableTasks })),
      levelThresholds,
    },
  };
}
