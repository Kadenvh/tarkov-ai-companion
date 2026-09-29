import type { LoadedWorld } from "@tac/data-core";
import {
  compileProgressionGoals,
  evaluateStoryState,
  type Goal,
  type GoalCompilation,
  type StoryGoalTarget,
} from "@tac/planner";
import type { ProfileStore } from "@tac/state-engine";
import { storyProgressOf } from "./story-progress.js";

type Applicability = "required" | "conditional" | "excluded";

export interface GoalStoryTargetReceipt {
  chapterId: string;
  chapterName: string;
  objectiveId?: string;
  objectiveName?: string;
  maps: string[];
  applicability: Exclude<Applicability, "excluded">;
  conditions: Array<{ decision: string; option: string }>;
}

export interface GoalCompilationReceipt {
  ready: boolean;
  blockers: string[];
  tasks: { total: number; completed: number; remaining: number };
  story: { total: number; completed: number; remaining: number; conditional: number };
  nextStoryTargets: GoalStoryTargetReceipt[];
  storyAlternativeGates: GoalCompilation["storyAlternativeGates"];
  prestigeStages: GoalCompilation["prestigeStages"];
}

export interface CompiledGoals {
  compilation: GoalCompilation;
  receipt: GoalCompilationReceipt;
}

function applicabilityOf(target: StoryGoalTarget, decisions: Record<string, string>): Applicability {
  const conditions = target.conditions ?? [];
  if (conditions.some((condition) => decisions[condition.decision] !== undefined &&
    decisions[condition.decision] !== condition.option)) return "excluded";
  return conditions.some((condition) => decisions[condition.decision] === undefined)
    ? "conditional"
    : "required";
}

function storyTargetReceipt(
  world: LoadedWorld,
  target: StoryGoalTarget,
  applicability: Exclude<Applicability, "excluded">,
): GoalStoryTargetReceipt {
  const chapter = world.story.chapters.find((candidate) => candidate.id === target.chapterId);
  const objective = chapter?.stages.find((candidate) => candidate.id === target.objectiveId);
  return {
    chapterId: target.chapterId,
    chapterName: chapter?.name ?? target.chapterId,
    ...(target.objectiveId ? { objectiveId: target.objectiveId } : {}),
    ...(objective ? { objectiveName: objective.name } : {}),
    maps: (objective?.maps ?? []).map((map) => world.mapName(map)),
    applicability,
    conditions: target.conditions ?? [],
  };
}

function storyOrder(world: LoadedWorld, target: StoryGoalTarget): number {
  const chapterIndex = [...world.story.chapters]
    .sort((left, right) => left.order - right.order)
    .findIndex((chapter) => chapter.id === target.chapterId);
  const chapter = world.story.chapters.find((candidate) => candidate.id === target.chapterId);
  const stageIndex = chapter?.stages.findIndex((stage) => stage.id === target.objectiveId) ?? -1;
  return chapterIndex * 10_000 + Math.max(0, stageIndex);
}

export function compileGoals(world: LoadedWorld, store: ProfileStore, goals: Goal[]): CompiledGoals {
  const player = store.toPlayerState();
  const progress = storyProgressOf(store);
  const compilation = compileProgressionGoals(world, goals, {
    completed: new Set(player.completedTasks),
    failed: new Set(player.failedTasks),
    prestige: player.prestige,
  });
  const evaluation = evaluateStoryState(world.story, progress, world.storyEvidence);
  const doneTasks = new Set(player.completedTasks);
  const doneObjectives = new Set(evaluation.completedObjectiveIds);
  const doneChapters = new Set(evaluation.completedChapterIds);
  const applicable = [...compilation.storyTargets]
    .sort((left, right) => storyOrder(world, left) - storyOrder(world, right))
    .map((target) => ({ target, applicability: applicabilityOf(target, progress.decisions) }))
    .filter((entry) => entry.applicability !== "excluded");
  const required = applicable.filter((entry) => entry.applicability === "required");
  const isComplete = ({ target }: (typeof required)[number]): boolean => target.objectiveId
    ? doneObjectives.has(target.objectiveId)
    : doneChapters.has(target.chapterId);
  const completeStory = required.filter(isComplete).length;
  const taskCompleted = compilation.taskIds.filter((id) => doneTasks.has(id)).length;
  const blockers = [...new Set(compilation.blockers)];
  const nextStoryTargets = applicable
    .filter((entry) => entry.applicability === "conditional" || !isComplete(entry))
    .slice(0, 12)
    .map(({ target, applicability }) => storyTargetReceipt(
      world,
      target,
      applicability as Exclude<Applicability, "excluded">,
    ));

  return {
    compilation,
    receipt: {
      ready: blockers.length === 0,
      blockers,
      tasks: {
        total: compilation.taskIds.length,
        completed: taskCompleted,
        remaining: compilation.taskIds.length - taskCompleted,
      },
      story: {
        total: required.length,
        completed: completeStory,
        remaining: required.length - completeStory,
        conditional: applicable.length - required.length,
      },
      nextStoryTargets,
      storyAlternativeGates: compilation.storyAlternativeGates,
      prestigeStages: compilation.prestigeStages,
    },
  };
}
