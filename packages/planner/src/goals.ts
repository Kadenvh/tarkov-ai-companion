import { KAPPA_REWORK, missingKappaReworkIds, type TaskGraph } from "@tac/data-core";

export type Goal =
  | { type: "kappa" }
  | { type: "lightkeeper" }
  | { type: "level"; level: number }
  | { type: "tasks"; ids: string[] };

/** Player facts goal resolution may consult (branch choices already made). */
export interface GoalState {
  completed: Set<string>;
  failed: Set<string>;
}

const EMPTY_GOAL_STATE: GoalState = { completed: new Set(), failed: new Set() };

/**
 * Kappa quest anchors under the 1.1 Collector rework (research/14): the fixed
 * anchors plus, per OR-group, the single branch that matches the player's own
 * choices — completed wins, else the first branch not failed/locked out, else
 * the group's canonical first entry. Falls back to the legacy kappaRequired
 * flags when the graph predates the rework ids.
 */
function kappaTargets(graph: TaskGraph, state: GoalState): string[] {
  if (missingKappaReworkIds(graph).length > 0) {
    return Object.values(graph.tasks).filter((t) => t.kappaRequired).map((t) => t.id);
  }
  const targets: string[] = [...KAPPA_REWORK.anchorTasks];
  for (const group of KAPPA_REWORK.anchorAlternatives) {
    const chosen =
      group.find((id) => state.completed.has(id)) ??
      group.find((id) => {
        if (state.failed.has(id)) return false;
        // locked out: a mutually-exclusive sibling was already completed
        return !(graph.fails.get(id) ?? []).some((failer) => state.completed.has(failer));
      }) ??
      group[0]!;
    targets.push(chosen);
  }
  return targets;
}

/** Target tasks named directly by a goal (before prerequisite closure). */
function targetTasks(graph: TaskGraph, goal: Goal, state: GoalState): string[] {
  switch (goal.type) {
    case "kappa":
      return kappaTargets(graph, state);
    case "lightkeeper":
      return Object.values(graph.tasks).filter((t) => t.lightkeeperRequired).map((t) => t.id);
    case "tasks":
      return goal.ids.filter((id) => graph.tasks[id]);
    case "level":
      return []; // level goals are satisfied by XP accrual, not a task set
  }
}

/** Walk `complete`/`failed` prerequisite edges to collect the full closure of a target set. */
export function prerequisiteClosure(graph: TaskGraph, targets: Iterable<string>): Set<string> {
  const closure = new Set<string>();
  const stack = [...targets];
  while (stack.length) {
    const id = stack.pop()!;
    if (closure.has(id)) continue;
    closure.add(id);
    for (const req of graph.requires.get(id) ?? []) {
      if (graph.tasks[req.task] && !closure.has(req.task)) stack.push(req.task);
    }
  }
  return closure;
}

/** The union goal task set (targets + all prerequisites) across multiple goals. */
export function resolveGoalTasks(graph: TaskGraph, goals: Goal[], state: GoalState = EMPTY_GOAL_STATE): Set<string> {
  const targets = goals.flatMap((g) => targetTasks(graph, g, state));
  const closure = prerequisiteClosure(graph, targets);
  // Kappa OR-groups: a non-chosen branch is never a completion goal (finishing
  // the chosen branch fails it). It still enters the closure via its
  // `["active"]` requirement edge — prune the task itself; its prerequisite
  // chain stays, since making the branch point active is genuinely required.
  if (goals.some((g) => g.type === "kappa") && missingKappaReworkIds(graph).length === 0) {
    const chosen = new Set(targets);
    for (const group of KAPPA_REWORK.anchorAlternatives) {
      for (const id of group) if (!chosen.has(id)) closure.delete(id);
    }
  }
  return closure;
}

/** Whether any goal is Kappa — callers use this to attach loyalty targets (SPEC #12). */
export function wantsKappa(goals: Goal[]): boolean {
  return goals.some((g) => g.type === "kappa");
}

export function maxLevelGoal(goals: Goal[]): number {
  return Math.max(0, ...goals.filter((g): g is { type: "level"; level: number } => g.type === "level").map((g) => g.level));
}
