import type { LoadedWorld } from "@tac/data-core";
import type { ProfileStore } from "@tac/state-engine";
import { storyProgressOf, type StoryProgress } from "./story-progress.js";
import { buildTaskGraphView } from "./task-graph-view.js";

const MAP_ORDER = [
  "Shoreline", "Icebreaker", "The Labyrinth", "The Lab", "Customs", "Factory",
  "Reserve", "Lighthouse", "Interchange", "Woods", "Ground Zero", "Streets of Tarkov",
];

function bucketName(name: string): string | null {
  const lower = name.toLowerCase();
  if (lower.includes("ground zero")) return "Ground Zero";
  if (lower.includes("factory")) return "Factory";
  if (lower === "labs" || lower === "laboratory") return "The Lab";
  return MAP_ORDER.find((map) => map.toLowerCase() === lower) ?? null;
}

type StoryStage = LoadedWorld["story"]["chapters"][number]["stages"][number];

function isStoryStageVisible(stage: StoryStage, decisions: StoryProgress["decisions"]): boolean {
  const conditions = [...(stage.condition ? [stage.condition] : []), ...(stage.conditions ?? [])];
  return !conditions.some((condition) => {
    const chosen = decisions[condition.decision];
    return chosen !== undefined && chosen !== condition.option;
  });
}

function completedStoryChapters(world: LoadedWorld, progress: StoryProgress): Set<string> {
  return new Set(world.story.chapters
    .filter((chapter) => chapter.stages
      .filter((stage) => !stage.optional && isStoryStageVisible(stage, progress.decisions))
      .every((stage) => progress.stages[stage.id]))
    .map((chapter) => chapter.id));
}

function addCurrentStorySteps(
  world: LoadedWorld,
  store: ProfileStore,
  buckets: Map<string, Record<string, unknown>[]>,
): number {
  const progress = storyProgressOf(store);
  const completedChapters = completedStoryChapters(world, progress);
  let mapped = 0;
  for (const chapter of world.story.chapters) {
    if (!(chapter.requirements ?? []).every((id) => completedChapters.has(id))) continue;
    const stage = chapter.stages.find((candidate) =>
      !candidate.optional && isStoryStageVisible(candidate, progress.decisions) && !progress.stages[candidate.id]);
    if (!stage?.maps?.length) continue;
    const maps = [...new Set(stage.maps.map((map) => bucketName(world.mapName(map))).filter((map): map is string => !!map))];
    for (const map of maps) {
      buckets.get(map)!.push({
        source: "storyline",
        taskId: stage.sourceTaskId ?? chapter.sourceTaskId ?? chapter.id,
        taskName: chapter.name,
        objectiveId: stage.id,
        description: stage.name,
        hint: stage.hint ?? null,
        type: "story",
        optional: false,
        progress: null,
        target: 1,
        trader: "Storyline",
        status: "started",
        minPlayerLevel: 1,
        wikiLink: chapter.wikiPage,
      });
      mapped++;
    }
  }
  return mapped;
}

export function buildMapPreparation(world: LoadedWorld, store: ProfileStore) {
  const graph = buildTaskGraphView(world, store, new Set());
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const completedTasks = new Set(store.getTasks().filter((row) => row.complete).map((row) => row.taskId));
  const objectiveState = new Map(store.getObjectives().map((row) => [row.objectiveId, row]));
  const buckets = new Map(MAP_ORDER.map((name) => [name, [] as Record<string, unknown>[]]));

  for (const task of Object.values(world.graph.tasks)) {
    if (completedTasks.has(task.id)) continue;
    const node = nodes.get(task.id);
    if (node?.status !== "started") continue;
    for (const objective of task.objectives) {
      const progress = objectiveState.get(objective.id);
      if (progress?.complete) continue;
      const rawMaps = objective.maps?.length ? objective.maps : task.map ? [task.map] : [];
      const mapNames = [...new Set(rawMaps.map((map) => bucketName(world.mapName(map))).filter((map): map is string => !!map))];
      for (const map of mapNames) {
        buckets.get(map)!.push({
          source: "task",
          taskId: task.id,
          taskName: task.name,
          objectiveId: objective.id,
          description: objective.description?.trim() || objective.type,
          hint: null,
          type: objective.type,
          optional: objective.optional ?? false,
          progress: progress ? { count: progress.count, complete: progress.complete } : null,
          target: typeof objective["count"] === "number" ? objective["count"] : 1,
          trader: node?.trader.name ?? task.trader,
          status: node?.status ?? "blocked",
          minPlayerLevel: task.minPlayerLevel ?? 1,
          wikiLink: task.wikiLink ?? null,
        });
      }
    }
  }

  const activeStorySteps = addCurrentStorySteps(world, store, buckets);

  return {
    scope: {
      status: "started",
      source: "eft-log",
      activeTasks: graph.summary.started,
      activeStorySteps,
      note: "Trader tasks require an EFT task-start event. Storyline entries are the next incomplete, map-backed steps from manual Storyline progress.",
    },
    maps: MAP_ORDER.map((name) => ({
      name,
      objectives: buckets.get(name)!.sort((left, right) =>
        String(left["source"]).localeCompare(String(right["source"])) ||
        String(left["taskName"]).localeCompare(String(right["taskName"])) ||
        String(left["description"]).localeCompare(String(right["description"])),
      ),
    })),
  };
}
