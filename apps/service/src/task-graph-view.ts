import { loadTraders, type LoadedWorld, type Task, type TraderRequirement } from "@tac/data-core";
import { isAvailable, isLockedOut, LevelCurve, PlayerState, toSim } from "@tac/planner";
import type { ProfileStore } from "@tac/state-engine";

export type TaskGraphStatus = "completed" | "failed" | "started" | "available" | "unverified" | "locked" | "blocked";

export interface TraderGateView {
  trader: { id: string; name: string } | null;
  requirementType: string;
  compareMethod: string;
  required: number | null;
  actual: number | null;
  satisfied: boolean | null;
}

export interface TaskGraphNode {
  id: string;
  name: string;
  trader: { id: string; name: string };
  map: { id: string; name: string } | null;
  minPlayerLevel: number;
  faction: string;
  status: TaskGraphStatus;
  statusSource: "progress" | "eft-log" | "derived";
  goalPath: boolean;
  kappaRequired: boolean;
  lightkeeperRequired: boolean;
  wikiLink: string | null;
  directUnlocks: number;
}

export interface TaskGraphEdge {
  from: string;
  to: string;
  kind: "requirement" | "failure";
  statuses: string[];
}

function taskStatus(
  context: {
    world: LoadedWorld;
    completed: Set<string>;
    failed: Set<string>;
    started: Set<string>;
    sim: ReturnType<typeof toSim>;
    traderGates: (task: Task) => TraderGateView[];
  },
  taskId: string,
): Pick<TaskGraphNode, "status" | "statusSource"> {
  const { world, completed, failed, started, sim } = context;
  if (completed.has(taskId)) return { status: "completed", statusSource: "progress" };
  if (failed.has(taskId)) return { status: "failed", statusSource: "progress" };
  if (started.has(taskId)) return { status: "started", statusSource: "eft-log" };
  if (isLockedOut(world.graph, sim, taskId)) return { status: "locked", statusSource: "derived" };
  if (!isAvailable(world.graph, sim, taskId)) return { status: "blocked", statusSource: "derived" };
  const gates = context.traderGates(world.graph.tasks[taskId]!);
  if (gates.some((gate) => gate.satisfied === false)) return { status: "blocked", statusSource: "derived" };
  if (gates.some((gate) => gate.satisfied === null)) return { status: "unverified", statusSource: "derived" };
  return { status: "available", statusSource: "derived" };
}

function compareRequirement(actual: number, method: string, required: number): boolean | null {
  if (method === ">=") return actual >= required;
  if (method === ">") return actual > required;
  if (method === "<=") return actual <= required;
  if (method === "<") return actual < required;
  if (method === "===" || method === "==" || method === "=") return actual === required;
  return null;
}

function traderGateView(
  requirement: TraderRequirement,
  traderStates: Map<string, { level: number; rep: number }>,
  traderNames: Record<string, string>,
): TraderGateView {
  const traderId = requirement.trader;
  const type = requirement.requirementType ?? "unknown";
  const method = requirement.compareMethod ?? "unknown";
  const required = requirement.value ?? null;
  const state = traderId ? traderStates.get(traderId) : undefined;
  const actual = type === "level" ? state?.level ?? null : type === "reputation" ? state?.rep ?? null : null;
  return {
    trader: traderId ? { id: traderId, name: traderNames[traderId] ?? traderId } : null,
    requirementType: type,
    compareMethod: method,
    required,
    actual,
    satisfied: actual === null || required === null ? null : compareRequirement(actual, method, required),
  };
}

function graphNode(
  context: { world: LoadedWorld; goalTaskIds: Set<string>; traderNames: Record<string, string> },
  task: Task,
  status: Pick<TaskGraphNode, "status" | "statusSource">,
): TaskGraphNode {
  const { world, goalTaskIds, traderNames } = context;
  const mapId = task.map ?? null;
  return {
    id: task.id,
    name: task.name,
    trader: { id: task.trader, name: traderNames[task.trader] ?? task.trader },
    map: mapId ? { id: mapId, name: world.mapName(mapId) } : null,
    minPlayerLevel: task.minPlayerLevel ?? 1,
    faction: task.factionName ?? "Any",
    ...status,
    goalPath: goalTaskIds.has(task.id),
    kappaRequired: task.kappaRequired ?? false,
    lightkeeperRequired: task.lightkeeperRequired ?? false,
    wikiLink: task.wikiLink ?? null,
    directUnlocks: world.graph.unlocks.get(task.id)?.length ?? 0,
  };
}

function graphEdges(world: LoadedWorld): TaskGraphEdge[] {
  const requirements = Object.values(world.graph.tasks).flatMap((task) =>
    task.taskRequirements.flatMap((requirement) => world.graph.tasks[requirement.task]
      ? [{ from: requirement.task, to: task.id, kind: "requirement" as const, statuses: requirement.status }]
      : []),
  );
  const failures = [...world.graph.fails].flatMap(([failedTask, causingTasks]) =>
    causingTasks.map((causingTask) => ({
      from: causingTask,
      to: failedTask,
      kind: "failure" as const,
      statuses: ["failed"],
    })),
  );
  return [...requirements, ...failures];
}

export function buildTaskGraphView(
  world: LoadedWorld,
  store: ProfileStore,
  goalTaskIds: Set<string>,
): { nodes: TaskGraphNode[]; edges: TaskGraphEdge[]; summary: Record<TaskGraphStatus, number> } {
  const player = PlayerState.parse(store.toPlayerState());
  const completed = new Set(player.completedTasks);
  const failed = new Set(player.failedTasks);
  const started = new Set(store.getStartedTaskIds());
  const curve = new LevelCurve(world.playerLevels);
  const sim = toSim(player, (level) => curve.xpForLevel(level));
  const traderNames = Object.fromEntries(
    Object.values(loadTraders(world.mode, world.ref)).map((trader) => [trader.id, trader.name]),
  );
  const traderStates = new Map(store.getTraders().map((trader) => [trader.traderId, trader]));
  const traderGates = (task: Task) => task.traderRequirements.map((requirement) =>
    traderGateView(requirement, traderStates, traderNames));
  const context = { world, goalTaskIds, traderNames };
  const statusContext = { world, completed, failed, started, sim, traderGates };
  const nodes = Object.values(world.graph.tasks)
    .map((task) => graphNode(context, task, taskStatus(statusContext, task.id)))
    .sort((left, right) => left.name.localeCompare(right.name));
  const summary = Object.fromEntries(
    (["completed", "failed", "started", "available", "unverified", "locked", "blocked"] as const)
      .map((status) => [status, nodes.filter((node) => node.status === status).length]),
  ) as Record<TaskGraphStatus, number>;
  return { nodes, edges: graphEdges(world), summary };
}

function requirementSatisfied(
  statuses: string[],
  taskId: string,
  completed: Set<string>,
  failed: Set<string>,
  started: Set<string>,
): boolean {
  return (statuses.includes("complete") && completed.has(taskId)) ||
    (statuses.includes("failed") && failed.has(taskId)) ||
    (statuses.includes("active") && (started.has(taskId) || completed.has(taskId)));
}

function tasksFailedBy(world: LoadedWorld, taskId: string): Array<{ id: string; name: string }> {
  return [...world.graph.fails]
    .filter(([, causingTasks]) => causingTasks.includes(taskId))
    .map(([failedTask]) => ({ id: failedTask, name: world.taskName(failedTask) }));
}

function objectiveDescription(objective: Task["objectives"][number]): string {
  const description = objective.description?.trim();
  return description && description !== objective.id && !/^[0-9a-f]{24}$/i.test(description)
    ? description
    : objective.type;
}

export function buildTaskGraphDetail(world: LoadedWorld, store: ProfileStore, taskId: string) {
  const task = world.graph.tasks[taskId];
  if (!task) return null;
  const state = store.getTasks();
  const completed = new Set(state.filter((row) => row.complete).map((row) => row.taskId));
  const failed = new Set(state.filter((row) => row.failed && !row.complete).map((row) => row.taskId));
  const started = new Set(store.getStartedTaskIds());
  const objectives = new Map(store.getObjectives().map((row) => [row.objectiveId, row]));
  const traderNames = Object.fromEntries(
    Object.values(loadTraders(world.mode, world.ref)).map((trader) => [trader.id, trader.name]),
  );
  const traderStates = new Map(store.getTraders().map((trader) => [trader.traderId, trader]));
  return {
    id: task.id,
    name: task.name,
    experience: task.experience ?? 0,
    availableDelaySeconds: {
      min: task.availableDelaySecondsMin ?? null,
      max: task.availableDelaySecondsMax ?? null,
    },
    wikiLink: task.wikiLink ?? null,
    requirements: task.taskRequirements.map((requirement) => ({
      taskId: requirement.task,
      name: world.graph.tasks[requirement.task]?.name ?? requirement.task,
      statuses: requirement.status,
      satisfied: requirementSatisfied(requirement.status, requirement.task, completed, failed, started),
    })),
    unlocks: (world.graph.unlocks.get(task.id) ?? []).map((id) => ({ id, name: world.taskName(id) })),
    fails: tasksFailedBy(world, task.id),
    failedBy: (world.graph.fails.get(task.id) ?? []).map((id) => ({ id, name: world.taskName(id) })),
    objectives: task.objectives.map((objective) => ({
      id: objective.id,
      type: objective.type,
      description: objectiveDescription(objective),
      optional: objective.optional ?? false,
      maps: (objective.maps ?? []).map((map) => world.mapName(map)),
      progress: objectives.get(objective.id) ?? null,
    })),
    traderRequirements: task.traderRequirements.map((requirement) =>
      traderGateView(requirement, traderStates, traderNames)),
  };
}
