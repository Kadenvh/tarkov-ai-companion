import type { StoryDataset, WikiStoryEvidence } from "@tac/data-core";

export interface PlayerStoryProgress {
  stages: Record<string, boolean>;
  decisions: Record<string, string>;
}

export interface EvaluatedStoryChapter {
  chapterId: string;
  name: string;
  order: number;
  status: "complete" | "in-progress" | "not-started" | "blocked";
  stagesComplete: number;
  stagesTotal: number;
  optionalStagesTotal: number;
  unresolvedDecisions: number;
  evidenceRevisionId: number | null;
}

export interface StoryStateEvaluation {
  chapters: EvaluatedStoryChapter[];
  completedChapterIds: string[];
  completedObjectiveIds: string[];
  invalidStageIds: string[];
  invalidDecisions: Array<{ decisionId: string; optionId: string }>;
  blockers: string[];
}

function exclusiveComponents(chapter: StoryDataset["chapters"][number]): string[][] {
  const adjacency = new Map<string, Set<string>>();
  for (const stage of chapter.stages) {
    for (const other of stage.mutuallyExclusiveWith ?? []) {
      adjacency.set(stage.id, new Set([...(adjacency.get(stage.id) ?? []), other]));
      adjacency.set(other, new Set([...(adjacency.get(other) ?? []), stage.id]));
    }
  }
  const seen = new Set<string>();
  return [...adjacency.keys()].flatMap((start) => {
    if (seen.has(start)) return [];
    const component: string[] = [];
    const pending = [start];
    while (pending.length > 0) {
      const id = pending.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      component.push(id);
      pending.push(...(adjacency.get(id) ?? []));
    }
    return [component];
  });
}

function chapterCounts(
  chapter: StoryDataset["chapters"][number],
  completed: Set<string>,
  decisions: Record<string, string>,
): { complete: number; total: number; unresolvedDecisions: number } {
  const stageConditions = (stage: StoryDataset["chapters"][number]["stages"][number]) => [
    ...(stage.condition ? [stage.condition] : []),
    ...(stage.conditions ?? []),
  ];
  const applicable = chapter.stages.filter((stage) =>
    stageConditions(stage).every((condition) => decisions[condition.decision] === condition.option),
  );
  const relevantDecisions = new Set(chapter.stages.flatMap((stage) =>
    stageConditions(stage).flatMap((condition) => {
      const canReach = stageConditions(stage).every((other) =>
        other.decision === condition.decision || decisions[other.decision] === undefined || decisions[other.decision] === other.option,
      );
      return canReach ? [condition.decision] : [];
    }),
  ));
  const required = applicable.filter((stage) => !stage.optional).map((stage) => stage.id);
  const applicableIds = new Set(applicable.map((stage) => stage.id));
  const groups = exclusiveComponents(chapter)
    .map((group) => group.filter((id) => applicableIds.has(id)))
    .filter((group) => group.length > 0);
  const grouped = new Set(groups.flat());
  const standalone = required.filter((id) => !grouped.has(id));
  const complete = standalone.filter((id) => completed.has(id)).length +
    groups.filter((group) => group.some((id) => completed.has(id))).length;
  const unresolvedDecisions = [...relevantDecisions].filter((decision) => decisions[decision] === undefined).length;
  return { complete, total: standalone.length + groups.length, unresolvedDecisions };
}

function invalidDecisions(story: StoryDataset, progress: PlayerStoryProgress): StoryStateEvaluation["invalidDecisions"] {
  const decisions = new Map(story.decisions.map((decision) => [decision.id, decision]));
  return Object.entries(progress.decisions).flatMap(([decisionId, optionId]) => {
    const decision = decisions.get(decisionId);
    return decision?.options.some((option) => option.id === optionId) ? [] : [{ decisionId, optionId }];
  });
}

export function evaluateStoryState(
  story: StoryDataset,
  progress: PlayerStoryProgress,
  evidence?: WikiStoryEvidence,
): StoryStateEvaluation {
  const stageIds = new Set(story.chapters.flatMap((chapter) => chapter.stages.map((stage) => stage.id)));
  const completed = new Set(Object.entries(progress.stages).filter(([, done]) => done).map(([id]) => id));
  const invalidStageIds = [...completed].filter((id) => !stageIds.has(id)).sort();
  const blockers = [...(evidence?.blockers.map((blocker) => blocker.message) ?? [])];
  const chapters = story.chapters.map((chapter) => {
    const counts = chapterCounts(chapter, completed, progress.decisions);
    const anyDone = chapter.stages.some((stage) => completed.has(stage.id));
    const chapterEvidence = evidence?.chapters[chapter.id];
    const status = chapterEvidence && !chapterEvidence.verified
      ? "blocked" as const
      : counts.total > 0 && counts.complete === counts.total && counts.unresolvedDecisions === 0
        ? "complete" as const
        : anyDone
          ? "in-progress" as const
          : "not-started" as const;
    return {
      chapterId: chapter.id,
      name: chapter.name,
      order: chapter.order,
      status,
      stagesComplete: counts.complete,
      stagesTotal: counts.total,
      optionalStagesTotal: chapter.stages.filter((stage) => stage.optional).length,
      unresolvedDecisions: counts.unresolvedDecisions,
      evidenceRevisionId: chapterEvidence?.revisionId ?? null,
    };
  });
  return {
    chapters,
    completedChapterIds: chapters.filter((chapter) => chapter.status === "complete").map((chapter) => chapter.chapterId),
    completedObjectiveIds: [...completed].filter((id) => stageIds.has(id)).sort(),
    invalidStageIds,
    invalidDecisions: invalidDecisions(story, progress),
    blockers,
  };
}
