import type { StoryDataset } from "./story/schema.js";
import type { Task } from "./tasks.js";
import { buildTaskGraph, validateGraph } from "./graph.js";
import { buildStoryTaskBridge } from "./progression-links.js";
import type { WikiStoryEvidence } from "./story/evidence.js";

export type KnowledgeAuditMode = "regular" | "pve" | "pvp-season";

const MODE_ARGUMENTS = new Map<string, KnowledgeAuditMode>([
  ["--pvp", "regular"],
  ["--regular", "regular"],
  ["--pve", "pve"],
  ["--seasonal", "pvp-season"],
  ["--pvp-season", "pvp-season"],
]);

export function parseKnowledgeAuditMode(args: string[]): KnowledgeAuditMode {
  if (args.length === 0) return "regular";
  if (args.length === 1) {
    const mode = MODE_ARGUMENTS.get(args[0]!);
    if (mode) return mode;
  }
  throw new Error(`Usage: knowledge:audit [--pvp|--regular|--pve|--seasonal]; received: ${args.join(" ")}`);
}

export interface Coverage {
  present: number;
  total: number;
  percent: number;
}

export interface KnowledgeFinding {
  id: string;
  severity: "blocker" | "warning";
  message: string;
}

export interface KnowledgeAudit {
  readyForGoalPlanning: boolean;
  goalReadiness: {
    taskGoals: boolean;
    storyEndings: boolean;
    prestige: boolean;
  };
  findings: KnowledgeFinding[];
  tasks: {
    total: number;
    wikiLinks: Coverage;
    objectives: number;
    objectiveDescriptions: Coverage;
    taskMapAssignments: Coverage;
    objectiveMapAssignments: Coverage;
    taskRequirements: number;
    traderRequirements: number;
    traderStandingRewards: number;
    objectiveTypes: Record<string, number>;
  };
  graph: {
    directUnlockEdges: number;
    tasksWithDirectUnlocks: number;
    danglingRequirementRefs: number;
    cycleTaskCount: number;
  };
  prestige: {
    levels: number;
    conditions: number;
    taskReferences: number;
    storyRequirements: number;
    missingTaskReferences: number;
    missingStoryReferences: number;
  };
  wiki: {
    observedAt: string;
    verifiedChapters: Coverage;
    blockerCount: number;
  } | null;
  story: {
    source: "legacy" | "overlay";
    chapters: number;
    storyQuests: number;
    stages: number;
    chapterQuestBindings: Coverage;
    stageQuestBindings: Coverage;
    stageObjectiveBindings: Coverage;
    storyQuestObjectiveBindings: Coverage;
    chapterNativeObjectives: number;
    crossPlaneUnlockEdges: number;
    crossPlaneUnlockTargets: number;
    crossPlaneUnlockGroups: number;
    crossPlaneTaskJoins: Coverage;
    chapterRequirementEdges: number;
    mutualExclusionEdges: number;
    endingAssignments: number;
    missingStoryReferences: number;
    missingTaskUnlockReferences: number;
  };
}

function coverage(present: number, total: number): Coverage {
  return {
    present,
    total,
    percent: total === 0 ? 100 : Number(((present / total) * 100).toFixed(1)),
  };
}

function hasReadableDescription(objective: Task["objectives"][number]): boolean {
  const description = objective.description?.trim();
  return Boolean(description && description !== objective.id && !/^[0-9a-f]{24}$/i.test(description));
}

function countObjectiveTypes(tasks: Task[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const objective of tasks.flatMap((task) => task.objectives)) {
    counts[objective.type] = (counts[objective.type] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([left], [right]) => left.localeCompare(right)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function auditPrestige(
  prestige: Record<string, unknown>[],
  taskRecords: Record<string, Task>,
  story: StoryDataset,
): KnowledgeAudit["prestige"] {
  const conditions = prestige.flatMap((level) => (Array.isArray(level["conditions"]) ? level["conditions"] : []));
  const taskReferences = conditions.filter(
    (condition) => isRecord(condition) && condition["type"] === "taskStatus" && typeof condition["task"] === "string",
  );
  const storyRequirements = prestige.flatMap((level) =>
    Array.isArray(level["storyRequirements"]) ? level["storyRequirements"] : [],
  );
  const storyById = new Map(story.chapters.map((chapter) => [chapter.id, chapter]));
  const missingStoryReferences = storyRequirements.filter((requirement) => {
    if (!isRecord(requirement) || typeof requirement["storyChapter"] !== "string") return true;
    const chapter = storyById.get(requirement["storyChapter"]);
    if (!chapter) return true;
    return typeof requirement["objective"] === "string"
      ? !chapter.stages.some((stage) => stage.id === requirement["objective"])
      : false;
  }).length;
  return {
    levels: prestige.length,
    conditions: conditions.length,
    taskReferences: taskReferences.length,
    storyRequirements: storyRequirements.length,
    missingTaskReferences: taskReferences.filter(
      (condition) => isRecord(condition) && typeof condition["task"] === "string" && !taskRecords[condition["task"]],
    ).length,
    missingStoryReferences,
  };
}

export function auditProgressionKnowledge(
  taskRecords: Record<string, Task>,
  story: StoryDataset,
  prestige: Record<string, unknown>[] = [],
  wikiEvidence?: WikiStoryEvidence,
): KnowledgeAudit {
  const tasks = Object.values(taskRecords);
  const objectives = tasks.flatMap((task) => task.objectives);
  const stages = story.chapters.flatMap((chapter) => chapter.stages);
  const graph = buildTaskGraph(taskRecords);
  const graphIssues = validateGraph(graph);
  const chapterQuestBindings = coverage(
    story.chapters.filter((chapter) => Boolean(chapter.sourceTaskId)).length,
    story.chapters.length,
  );
  const stageQuestBindings = coverage(
    stages.filter((stage) => Boolean(stage.sourceTaskId)).length,
    stages.length,
  );
  const stageObjectiveBindings = coverage(
    stages.filter((stage) => Boolean(stage.sourceObjectiveId)).length,
    stages.length,
  );
  const storyQuestObjectiveBindings = coverage(
    stages.filter((stage) => stage.sourceObjectiveKind === "storyQuestObjective").length,
    stages.length,
  );
  const storyQuestIds = new Set(
    stages
      .filter((stage) => stage.sourceObjectiveKind === "storyQuestObjective")
      .flatMap((stage) => (stage.sourceTaskId ? [stage.sourceTaskId] : [])),
  );
  const storyTaskBridge = buildStoryTaskBridge(story, taskRecords);
  const crossPlaneTaskJoins = coverage(
    storyTaskBridge.edges.filter((edge) => Boolean(taskRecords[edge.taskId])).length,
    storyTaskBridge.edges.length,
  );
  const chapterIds = new Set(story.chapters.map((chapter) => chapter.id));
  const stageIds = new Set(stages.map((stage) => stage.id));
  const endingIds = new Set(story.endings.map((ending) => ending.id));
  const chapterRequirementEdges = story.chapters.flatMap((chapter) => chapter.requirements ?? []);
  const mutualExclusionEdges = stages.flatMap((stage) => stage.mutuallyExclusiveWith ?? []);
  const endingAssignments = stages.flatMap((stage) => [
    ...(stage.endingId ? [stage.endingId] : []),
    ...(stage.endingIds ?? []),
  ]);
  const missingStoryReferences =
    chapterRequirementEdges.filter((id) => !chapterIds.has(id)).length +
    mutualExclusionEdges.filter((id) => !stageIds.has(id)).length +
    endingAssignments.filter((id) => !endingIds.has(id)).length;
  const findings: KnowledgeFinding[] = [];
  const prestigeAudit = auditPrestige(prestige, taskRecords, story);

  if (graphIssues.danglingRequirementRefs.length > 0) {
    findings.push({
      id: "task-graph-dangling-references",
      severity: "blocker",
      message: `${graphIssues.danglingRequirementRefs.length} task requirements reference missing tasks.`,
    });
  }
  if (graphIssues.cycle) {
    findings.push({
      id: "task-graph-cycle",
      severity: "blocker",
      message: `${graphIssues.cycle.length} tasks participate in a dependency cycle.`,
    });
  }
  const objectiveDescriptionCoverage = coverage(objectives.filter(hasReadableDescription).length, objectives.length);
  if (objectiveDescriptionCoverage.percent < 100) {
    findings.push({
      id: "task-objective-descriptions-incomplete",
      severity: "blocker",
      message: `${objectives.length - objectiveDescriptionCoverage.present} task objectives lack readable descriptions.`,
    });
  }
  if (chapterQuestBindings.percent < 100 || stageQuestBindings.percent < 100 || stageObjectiveBindings.percent < 100) {
    findings.push({
      id: "story-canonical-bindings-incomplete",
      severity: "blocker",
      message: `Story chapters are ${chapterQuestBindings.percent}% quest-bound; stages are ${stageQuestBindings.percent}% quest-bound and ${stageObjectiveBindings.percent}% objective-bound.`,
    });
  }
  if (crossPlaneTaskJoins.percent < 100) {
    findings.push({
      id: "story-task-unlocks-incomplete",
      severity: "blocker",
      message: `${storyTaskBridge.unresolvedTaskIds.length} story-unlocked trader tasks do not resolve in this mode.`,
    });
  }
  if (missingStoryReferences > 0) {
    findings.push({
      id: "story-graph-references-incomplete",
      severity: "blocker",
      message: `${missingStoryReferences} chapter, branch, or ending references do not resolve.`,
    });
  }
  if (prestigeAudit.missingTaskReferences > 0 || prestigeAudit.missingStoryReferences > 0) {
    findings.push({
      id: "prestige-canonical-bindings-incomplete",
      severity: "blocker",
      message: `Prestige has ${prestigeAudit.missingTaskReferences} missing task and ${prestigeAudit.missingStoryReferences} missing story references.`,
    });
  }
  for (const blocker of wikiEvidence?.blockers ?? []) {
    findings.push({ id: blocker.id, severity: "blocker", message: blocker.message });
  }

  const taskGoals = !findings.some((finding) =>
    ["task-graph-dangling-references", "task-graph-cycle", "task-objective-descriptions-incomplete"].includes(finding.id),
  );
  const storyEndings = taskGoals && !findings.some((finding) =>
    finding.id.startsWith("story-") || finding.id.startsWith("wiki-story-"),
  );
  const prestigeReady = storyEndings && !findings.some((finding) => finding.id.startsWith("prestige-"));
  const verifiedChapterCount = wikiEvidence
    ? Object.values(wikiEvidence.chapters).filter((chapter) => chapter.verified).length
    : 0;

  return {
    readyForGoalPlanning: taskGoals && storyEndings && prestigeReady,
    goalReadiness: { taskGoals, storyEndings, prestige: prestigeReady },
    findings,
    tasks: {
      total: tasks.length,
      wikiLinks: coverage(tasks.filter((task) => Boolean(task.wikiLink)).length, tasks.length),
      objectives: objectives.length,
      objectiveDescriptions: objectiveDescriptionCoverage,
      taskMapAssignments: coverage(tasks.filter((task) => Boolean(task.map)).length, tasks.length),
      objectiveMapAssignments: coverage(
        objectives.filter((objective) => (objective.maps?.length ?? 0) > 0).length,
        objectives.length,
      ),
      taskRequirements: tasks.reduce((sum, task) => sum + task.taskRequirements.length, 0),
      traderRequirements: tasks.reduce((sum, task) => sum + task.traderRequirements.length, 0),
      traderStandingRewards: tasks.reduce(
        (sum, task) => sum + (task.finishRewards?.traderStanding?.length ?? 0),
        0,
      ),
      objectiveTypes: countObjectiveTypes(tasks),
    },
    graph: {
      directUnlockEdges: [...graph.unlocks.values()].reduce((sum, ids) => sum + ids.length, 0),
      tasksWithDirectUnlocks: graph.unlocks.size,
      danglingRequirementRefs: graphIssues.danglingRequirementRefs.length,
      cycleTaskCount: graphIssues.cycle?.length ?? 0,
    },
    prestige: prestigeAudit,
    wiki: wikiEvidence
      ? {
          observedAt: wikiEvidence.observedAt,
          verifiedChapters: coverage(verifiedChapterCount, Object.keys(wikiEvidence.chapters).length),
          blockerCount: wikiEvidence.blockers.length,
        }
      : null,
    story: {
      source: stages.some((stage) => stage.sourceObjectiveKind) ? "overlay" : "legacy",
      chapters: story.chapters.length,
      storyQuests: storyQuestIds.size,
      stages: stages.length,
      chapterQuestBindings,
      stageQuestBindings,
      stageObjectiveBindings,
      storyQuestObjectiveBindings,
      chapterNativeObjectives: stages.filter((stage) => stage.sourceObjectiveKind === "storyObjective").length,
      crossPlaneUnlockEdges: storyTaskBridge.edges.length,
      crossPlaneUnlockTargets: new Set(storyTaskBridge.edges.map((edge) => edge.taskId)).size,
      crossPlaneUnlockGroups: storyTaskBridge.unlockGroups.length,
      crossPlaneTaskJoins,
      chapterRequirementEdges: chapterRequirementEdges.length,
      mutualExclusionEdges: mutualExclusionEdges.length,
      endingAssignments: endingAssignments.length,
      missingStoryReferences,
      missingTaskUnlockReferences: storyTaskBridge.edges.length - crossPlaneTaskJoins.present,
    },
  };
}
