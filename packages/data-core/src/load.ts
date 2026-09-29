import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { GameMode } from "@tac/shared";
import { latestSnapshot, loadRaw, loadStrings, tr, type SnapshotRef } from "./snapshot.js";
import { parseTasks } from "./tasks.js";
import { buildTaskGraph, type TaskGraph } from "./graph.js";
import {
  loadPinnedOverlay,
  reconcilePrestige,
  reconcileTasks,
  storyDatasetFromOverlay,
  type OverlayApplicationReceipt,
  type OverlayStoryChapter,
  type SeasonalPerk,
  type GameEdition,
} from "./overlay.js";
import { storyDir } from "./paths.js";
import { buildStoryTaskBridge, type StoryTaskBridge } from "./progression-links.js";
import { parseStoryDataset, type StoryDataset } from "./story/schema.js";
import { applyWikiStoryEvidence, loadWikiStoryEvidence, type WikiStoryEvidence } from "./story/evidence.js";

export interface LoadedWorld {
  ref: SnapshotRef;
  mode: GameMode;
  graph: TaskGraph;
  /** resolve a task's display name via the string table */
  taskName: (id: string) => string;
  /** resolve a map id to its display name (maps are also translation-keyed) */
  mapName: (id: string) => string;
  playerLevels: { level: number; exp: number }[];
  storyChapters: OverlayStoryChapter[];
  story: StoryDataset;
  storyEvidence: WikiStoryEvidence;
  storyTaskBridge: StoryTaskBridge;
  prestige: Record<string, unknown>[];
  prestigeSourceMode: GameMode;
  seasonalPerks: SeasonalPerk[];
  editions: GameEdition[];
  overlay: OverlayApplicationReceipt;
}

function localizeTask(task: ReturnType<typeof parseTasks>[string], strings: Record<string, string>): void {
  task.name = tr(strings, task.name);
  for (const objective of [...task.objectives, ...(task.failConditions ?? [])]) {
    if (objective.description) objective.description = tr(strings, objective.description);
  }
}

/**
 * One-call world loader: builds the task graph with display names resolved and
 * exposes the XP curve. Names are written back onto each task so downstream
 * consumers (planner) can read `task.name` directly.
 */
export function loadWorld(mode: GameMode = "regular", ref: SnapshotRef = latestSnapshot(mode)): LoadedWorld {
  const tasksRaw = loadRaw(ref, mode, "tasks") as Record<string, unknown>;
  const baseTasks = parseTasks(tasksRaw);
  const strings = loadStrings(ref, mode, "tasks");
  for (const task of Object.values(baseTasks)) localizeTask(task, strings);

  const pinned = loadPinnedOverlay();
  const reconciled = reconcileTasks(baseTasks, mode, ref.version, pinned);
  const tasks = reconciled.tasks;

  const graph = buildTaskGraph(tasks);
  const items = loadRaw(ref, mode, "items") as { playerLevels?: { level: number; exp: number }[] };

  const mapsRaw = loadRaw(ref, mode, "maps") as { maps: Record<string, { id: string; name: string }> };
  const mapStrings = loadStrings(ref, mode, "maps");
  const mapNames = new Map<string, string>();
  for (const m of Object.values(mapsRaw.maps ?? {})) mapNames.set(m.id, tr(mapStrings, m.name));

  const modePrestige = Array.isArray(tasksRaw["prestige"]) ? tasksRaw["prestige"] : [];
  const prestigeSourceMode: GameMode = modePrestige.length > 0 ? mode : "regular";
  const prestigeBase =
    modePrestige.length > 0
      ? modePrestige
      : ((loadRaw(ref, "regular", "tasks") as Record<string, unknown>)["prestige"] ?? []);
  const legacyStory = parseStoryDataset(JSON.parse(readFileSync(join(storyDir(), "story.json"), "utf8")));
  const overlayStory = reconciled.receipt.applied
    ? storyDatasetFromOverlay(legacyStory, pinned.overlay)
    : legacyStory;
  const storyEvidence = loadWikiStoryEvidence();
  if (reconciled.receipt.applied && storyEvidence.overlayVersion !== pinned.manifest.overlayVersion) {
    throw new Error(`Wiki story evidence targets overlay ${storyEvidence.overlayVersion}, not ${pinned.manifest.overlayVersion}`);
  }
  const story = reconciled.receipt.applied ? applyWikiStoryEvidence(overlayStory, storyEvidence) : overlayStory;

  return {
    ref,
    mode,
    graph,
    taskName: (id) => tasks[id]?.name ?? id,
    mapName: (id) => mapNames.get(id) ?? id,
    playerLevels: items.playerLevels ?? [],
    storyChapters: reconciled.receipt.applied ? Object.values(pinned.overlay.storyChapters) : [],
    story,
    storyEvidence,
    storyTaskBridge: buildStoryTaskBridge(story, tasks),
    prestige: reconciled.receipt.applied
      ? reconcilePrestige(prestigeBase, pinned.overlay)
      : Array.isArray(prestigeBase)
        ? (prestigeBase as Record<string, unknown>[])
        : [],
    prestigeSourceMode,
    seasonalPerks: reconciled.receipt.applied ? Object.values(pinned.overlay.seasonalPerks) : [],
    editions: reconciled.receipt.applied ? Object.values(pinned.overlay.editions) : [],
    overlay: reconciled.receipt,
  };
}
