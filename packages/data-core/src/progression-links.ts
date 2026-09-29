import type { StoryDataset } from "./story/schema.js";
import type { Task } from "./tasks.js";

export interface StoryTaskUnlockEdge {
  chapterId: string;
  chapterQuestId?: string;
  taskId: string;
  evidencePath: string;
}

export interface StoryTaskUnlockGroup {
  taskId: string;
  semantics: "any";
  chapterIds: string[];
}

export interface StoryTaskBridge {
  edges: StoryTaskUnlockEdge[];
  unlockGroups: StoryTaskUnlockGroup[];
  unresolvedTaskIds: string[];
}

export function buildStoryTaskBridge(
  story: StoryDataset,
  tasks: Record<string, Task>,
): StoryTaskBridge {
  const edges = story.chapters.flatMap((chapter) =>
    (chapter.questUnlocks ?? []).map((taskId, index) => ({
      chapterId: chapter.id,
      ...(chapter.sourceTaskId ? { chapterQuestId: chapter.sourceTaskId } : {}),
      taskId,
      evidencePath: `storyChapters.${chapter.id}.questUnlocks[${index}]`,
    })),
  );
  const byTask = new Map<string, StoryTaskUnlockEdge[]>();
  for (const edge of edges) byTask.set(edge.taskId, [...(byTask.get(edge.taskId) ?? []), edge]);
  const unlockGroups = [...byTask].map(([taskId, taskEdges]) => ({
    taskId,
    semantics: "any" as const,
    chapterIds: [...new Set(taskEdges.map((edge) => edge.chapterId))].sort(),
  }));
  const unresolvedTaskIds = [...new Set(edges.filter((edge) => !tasks[edge.taskId]).map((edge) => edge.taskId))].sort();

  return { edges, unlockGroups, unresolvedTaskIds };
}
