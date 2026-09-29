import type { GameEdition, TaskGraph } from "@tac/data-core";

export interface TrackerTaskState {
  taskId: string;
  complete: boolean;
  failed: boolean;
}

export interface TrackerTaskSummaryInput {
  graph: TaskGraph;
  states: TrackerTaskState[];
  faction: string | null;
  gameEdition: number | undefined;
  prestige: number;
  editions: GameEdition[];
}

export interface TrackerTaskSummary {
  total: number;
  completed: number;
}

function excludedForEdition(gameEdition: number | undefined, editions: GameEdition[]): Set<string> {
  const excluded = new Set<string>();
  if (gameEdition === undefined) return excluded;
  const selected = editions.find((edition) => edition.value === gameEdition);
  if (!selected) return excluded;
  for (const id of selected.excludedTaskIds ?? []) excluded.add(id);
  for (const edition of editions) {
    if (edition.value === gameEdition) continue;
    for (const id of edition.exclusiveTaskIds ?? []) excluded.add(id);
  }
  for (const id of selected.exclusiveTaskIds ?? []) excluded.delete(id);
  return excluded;
}

function requiredPrestige(task: Record<string, unknown>): number | undefined {
  const requirement = task["requiredPrestige"];
  if (typeof requirement !== "object" || requirement === null) return undefined;
  const level = Number((requirement as Record<string, unknown>)["prestigeLevel"]);
  return Number.isFinite(level) ? level : undefined;
}

function dynamicInvalidTasks(
  graph: TaskGraph,
  states: Map<string, TrackerTaskState>,
  faction: string | null,
): Set<string> {
  const invalid = new Set<string>();
  const visited = new Set<string>();
  const successful = (id: string) => states.get(id)?.complete === true && states.get(id)?.failed !== true;

  const invalidate = (taskId: string, childOnly = false): void => {
    if (!graph.tasks[taskId]) return;
    if (!childOnly && !successful(taskId)) invalid.add(taskId);
    if (visited.has(taskId)) return;
    visited.add(taskId);
    if (successful(taskId)) return;
    for (const dependentId of graph.unlocks.get(taskId) ?? []) {
      const requirement = graph.requires.get(dependentId)?.find((entry) => entry.task === taskId);
      if (requirement?.status.includes("failed")) continue;
      invalidate(dependentId);
    }
  };

  for (const task of Object.values(graph.tasks)) {
    if (task.factionName && task.factionName !== "Any" && task.factionName !== faction) invalid.add(task.id);
  }
  for (const task of Object.values(graph.tasks)) {
    const requirements = graph.requires.get(task.id) ?? [];
    const impossibleFailedBranch = requirements.some((requirement) =>
      requirement.status.length === 1 && requirement.status[0] === "failed" && successful(requirement.task),
    );
    const failedPrerequisite = requirements.some((requirement) =>
      !requirement.status.includes("failed") &&
      (requirement.status.includes("complete") || requirement.status.includes("active")) &&
      states.get(requirement.task)?.failed === true,
    );
    if (impossibleFailedBranch || failedPrerequisite) invalidate(task.id);
  }
  for (const taskId of Object.keys(graph.tasks)) {
    if (!successful(taskId)) continue;
    for (const alternativeId of graph.fails.get(taskId) ?? []) invalidate(alternativeId);
  }
  return invalid;
}

export function trackerTaskSummary(input: TrackerTaskSummaryInput): TrackerTaskSummary {
  const states = new Map(input.states.map((state) => [state.taskId, state]));
  const invalid = dynamicInvalidTasks(input.graph, states, input.faction);
  const editionExcluded = excludedForEdition(input.gameEdition, input.editions);
  const relevant = Object.values(input.graph.tasks).filter((task) => {
    const state = states.get(task.id);
    const successful = state?.complete === true && state.failed !== true;
    const prestige = requiredPrestige(task);
    return (task.factionName === undefined || task.factionName === "Any" || task.factionName === input.faction) &&
      !editionExcluded.has(task.id) &&
      (prestige === undefined || prestige === input.prestige) &&
      state?.failed !== true &&
      (successful || !invalid.has(task.id));
  });
  return {
    total: relevant.length,
    completed: relevant.filter((task) => {
      const state = states.get(task.id);
      return state?.complete === true && state.failed !== true;
    }).length,
  };
}
