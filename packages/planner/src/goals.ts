import {
  KAPPA_REWORK,
  missingKappaReworkIds,
  type StoryDataset,
  type StoryTaskBridge,
  type StoryTaskUnlockGroup,
  type TaskGraph,
  type WikiStoryEvidence,
} from "@tac/data-core";

export type Goal =
  | { type: "kappa" }
  | { type: "lightkeeper" }
  | { type: "ending"; endingId: string }
  | { type: "prestige"; level: number }
  | { type: "level"; level: number }
  | { type: "tasks"; ids: string[] };

/** Player facts goal resolution may consult (branch choices already made). */
export interface GoalState {
  completed: Set<string>;
  failed: Set<string>;
  prestige?: number;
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
    case "ending":
    case "prestige":
    case "level":
      return []; // level goals are satisfied by XP accrual, not a task set
  }
}

export interface StoryGoalTarget {
  chapterId: string;
  objectiveId?: string;
  status: "complete";
  /** Branch decisions that must all match for this target to apply. */
  conditions?: Array<{ decision: string; option: string }>;
}

export interface PrestigeGoalStage {
  level: number;
  prestigeId: string;
  taskIds: string[];
  storyTargets: StoryGoalTarget[];
  otherConditions: Record<string, unknown>[];
}

export interface GoalCompilation {
  taskIds: string[];
  storyTargets: StoryGoalTarget[];
  storyAlternativeGates: StoryTaskUnlockGroup[];
  prestigeStages: PrestigeGoalStage[];
  blockers: string[];
}

export interface GoalKnowledge {
  graph: TaskGraph;
  story: StoryDataset;
  storyTaskBridge: StoryTaskBridge;
  prestige: Record<string, unknown>[];
  storyEvidence?: WikiStoryEvidence;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function storyTarget(requirement: Record<string, unknown>): StoryGoalTarget | undefined {
  if (typeof requirement["storyChapter"] !== "string") return undefined;
  return {
    chapterId: requirement["storyChapter"],
    ...(typeof requirement["objective"] === "string" ? { objectiveId: requirement["objective"] } : {}),
    status: "complete",
  };
}

function endingTargets(story: StoryDataset, endingId: string): StoryGoalTarget[] {
  return story.chapters.flatMap((chapter) =>
    chapter.stages
      .filter((stage) => !stage.optional &&
        (stage.endingId === endingId || stage.endingIds?.some((candidate) => candidate === endingId)))
      .map((stage) => {
        const conditions = [...(stage.condition ? [stage.condition] : []), ...(stage.conditions ?? [])];
        return {
          chapterId: chapter.id,
          objectiveId: stage.id,
          status: "complete" as const,
          ...(conditions.length > 0 ? { conditions } : {}),
        };
      }),
  );
}

function prestigeStages(
  prestige: Record<string, unknown>[],
  currentLevel: number,
  targetLevel: number,
): PrestigeGoalStage[] {
  return prestige.slice(currentLevel, targetLevel).map((entry, index) => {
    const conditions = Array.isArray(entry["conditions"]) ? entry["conditions"].filter(isRecord) : [];
    const requirements = Array.isArray(entry["storyRequirements"])
      ? entry["storyRequirements"].filter(isRecord)
      : [];
    return {
      level: currentLevel + index + 1,
      prestigeId: typeof entry["id"] === "string" ? entry["id"] : `prestige-${currentLevel + index + 1}`,
      taskIds: conditions.flatMap((condition) =>
        condition["type"] === "taskStatus" && typeof condition["task"] === "string" ? [condition["task"]] : [],
      ),
      storyTargets: requirements.flatMap((requirement) => {
        const target = storyTarget(requirement);
        return target ? [target] : [];
      }),
      otherConditions: conditions.filter((condition) => condition["type"] !== "taskStatus"),
    };
  });
}

function uniqueStoryTargets(targets: StoryGoalTarget[]): StoryGoalTarget[] {
  const unique = new Map(targets.map((target) => [`${target.chapterId}:${target.objectiveId ?? ""}`, target]));
  return [...unique.values()].sort((left, right) =>
    `${left.chapterId}:${left.objectiveId ?? ""}`.localeCompare(`${right.chapterId}:${right.objectiveId ?? ""}`),
  );
}

function addChapterRequirements(story: StoryDataset, targets: StoryGoalTarget[]): StoryGoalTarget[] {
  const chapters = new Map(story.chapters.map((chapter) => [chapter.id, chapter]));
  const expanded = [...targets];
  const visited = new Set<string>();
  const pending = targets.map((target) => target.chapterId);
  while (pending.length > 0) {
    const chapterId = pending.pop()!;
    if (visited.has(chapterId)) continue;
    visited.add(chapterId);
    for (const requiredId of chapters.get(chapterId)?.requirements ?? []) {
      expanded.push({ chapterId: requiredId, status: "complete" });
      pending.push(requiredId);
    }
  }
  return uniqueStoryTargets(expanded);
}

/** Compile mixed goals without collapsing story, task, and prestige namespaces. */
export function compileProgressionGoals(
  knowledge: GoalKnowledge,
  goals: Goal[],
  state: GoalState = EMPTY_GOAL_STATE,
): GoalCompilation {
  const blockers: string[] = [];
  const directTaskIds = resolveGoalTasks(knowledge.graph, goals, state);
  const endingGoalTargets = goals.flatMap((goal) => {
    if (goal.type !== "ending") return [];
    const targets = endingTargets(knowledge.story, goal.endingId);
    if (targets.length === 0) blockers.push(`Ending ${goal.endingId} has no canonical objective targets.`);
    return targets;
  });
  const currentPrestige = state.prestige ?? 0;
  const requestedPrestige = Math.max(
    currentPrestige,
    ...goals.filter((goal): goal is { type: "prestige"; level: number } => goal.type === "prestige").map((goal) => goal.level),
  );
  if (requestedPrestige > knowledge.prestige.length) {
    blockers.push(`Prestige ${requestedPrestige} exceeds the ${knowledge.prestige.length} canonical levels.`);
  }
  const stages = prestigeStages(knowledge.prestige, currentPrestige, Math.min(requestedPrestige, knowledge.prestige.length));
  const prestigeTaskIds = stages.flatMap((stage) => stage.taskIds);
  const missingPrestigeTasks = [...new Set(prestigeTaskIds.filter((taskId) => !knowledge.graph.tasks[taskId]))];
  for (const taskId of missingPrestigeTasks) blockers.push(`Prestige task ${taskId} is absent from the task graph.`);
  const taskIds = prerequisiteClosure(knowledge.graph, [...directTaskIds, ...prestigeTaskIds]);
  for (const taskId of missingPrestigeTasks) taskIds.delete(taskId);
  const storyTargets = addChapterRequirements(
    knowledge.story,
    [...endingGoalTargets, ...stages.flatMap((stage) => stage.storyTargets)],
  );
  const targetedChapters = new Set(storyTargets.map((target) => target.chapterId));
  for (const chapterId of targetedChapters) {
    const chapterEvidence = knowledge.storyEvidence?.chapters[chapterId];
    if (chapterEvidence && !chapterEvidence.verified) {
      blockers.push(`Story chapter ${chapterId} is not verified against its pinned Wiki revision.`);
    }
  }
  const storyAlternativeGates = knowledge.storyTaskBridge.unlockGroups.filter((group) => taskIds.has(group.taskId));
  for (const group of storyAlternativeGates) {
    if (knowledge.storyTaskBridge.unresolvedTaskIds.includes(group.taskId)) {
      blockers.push(`Story unlock target ${group.taskId} is absent from the task graph.`);
    }
  }

  return {
    taskIds: [...taskIds].sort(),
    storyTargets,
    storyAlternativeGates,
    prestigeStages: stages,
    blockers,
  };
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
