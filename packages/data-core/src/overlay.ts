import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { GameMode } from "@tac/shared";
import { z } from "zod";
import { overlayDir } from "./paths.js";
import { Task, type Objective, type Task as TaskType, type TraderRequirement } from "./tasks.js";
import { parseStoryDataset, type StoryDataset } from "./story/schema.js";

const EntityRef = z.object({ id: z.string(), name: z.string().optional() }).passthrough();
const TaskRequirementPatch = z.object({
  task: EntityRef,
  status: z.array(z.enum(["complete", "failed", "active"])).nonempty(),
});
const TaskPatch = z
  .object({
    disabled: z.boolean().optional(),
    objectives: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
    objectivesAdd: z.array(z.record(z.string(), z.unknown())).optional(),
    taskRequirements: z.array(TaskRequirementPatch).optional(),
    traderRequirements: z.array(z.record(z.string(), z.unknown())).optional(),
    finishRewards: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();
const TaskAddition = TaskPatch.extend({
  id: z.string(),
  name: z.string(),
  trader: EntityRef,
  objectives: z.array(z.record(z.string(), z.unknown())),
});
const StoryObjective = z
  .object({
    id: z.string(),
    type: z.enum(["main", "optional"]),
    description: z.string(),
    sourceQuestId: z.string().optional(),
    maps: z.array(EntityRef).optional(),
    mutuallyExclusiveWith: z.array(z.string()).optional(),
    endingId: z.enum(["savior", "survivor", "fallen", "debtor"]).optional(),
    unlocks: z.array(z.object({ type: z.string(), id: z.string().optional(), name: z.string() }).passthrough()).optional(),
  })
  .passthrough();
export const OverlayStoryChapter = z
  .object({
    id: z.string(),
    name: z.string(),
    normalizedName: z.string(),
    wikiLink: z.string(),
    order: z.number().int().positive(),
    chapterQuestId: z.string(),
    description: z.string().optional(),
    notes: z.string().nullable().optional(),
    activation: z.object({ summary: z.string().optional() }).passthrough().optional(),
    autoStart: z.boolean().optional(),
    chapterRequirements: z.array(EntityRef).default([]),
    questUnlocks: z.array(EntityRef).default([]),
    objectives: z.array(StoryObjective).default([]),
  })
  .passthrough();
export type OverlayStoryChapter = z.infer<typeof OverlayStoryChapter>;

export const SeasonalPerk = z
  .object({
    id: z.string(),
    type: z.string(),
    name: z.string(),
    description: z.string().optional(),
    points: z.number().nullable().optional(),
    mutuallyExclusiveSeasonalPerkIds: z.array(z.string()).optional(),
    effects: z.array(z.record(z.string(), z.unknown())).optional(),
  })
  .passthrough();
export type SeasonalPerk = z.infer<typeof SeasonalPerk>;

export const GameEdition = z.object({
  id: z.string(),
  value: z.number(),
  title: z.string(),
  exclusiveTaskIds: z.array(z.string()).optional(),
  excludedTaskIds: z.array(z.string()).optional(),
}).passthrough();
export type GameEdition = z.infer<typeof GameEdition>;

export const PinnedOverlay = z
  .object({
    tasks: z.record(z.string(), TaskPatch).default({}),
    tasksAdd: z.record(z.string(), TaskAddition).default({}),
    storyChapters: z.record(z.string(), OverlayStoryChapter).default({}),
    prestige: z.record(z.string(), z.record(z.string(), z.unknown())).default({}),
    seasonalPerks: z.record(z.string(), SeasonalPerk).default({}),
    editions: z.record(z.string(), GameEdition).default({}),
    modes: z
      .object({
        regular: z.object({ tasks: z.record(z.string(), TaskPatch).default({}), tasksAdd: z.record(z.string(), TaskAddition).default({}) }).optional(),
        pve: z.object({ tasks: z.record(z.string(), TaskPatch).default({}), tasksAdd: z.record(z.string(), TaskAddition).default({}) }).optional(),
        "pvp-season": z.object({ tasks: z.record(z.string(), TaskPatch).default({}), tasksAdd: z.record(z.string(), TaskAddition).default({}) }).optional(),
      })
      .passthrough()
      .default({}),
    locales: z
      .record(
        z.string(),
        z.object({ tasks: z.record(z.string(), z.record(z.string(), z.unknown())).default({}) }).passthrough(),
      )
      .default({}),
    $meta: z.object({ version: z.string(), generated: z.string(), sha256: z.string().optional() }),
  })
  .passthrough();
export type PinnedOverlay = z.infer<typeof PinnedOverlay>;

export const OverlayManifest = z.object({
  schemaVersion: z.literal(1),
  source: z.string().url(),
  license: z.literal("MIT"),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  artifactUrl: z.string().url(),
  overlayVersion: z.string(),
  generated: z.string(),
  pinnedAt: z.string(),
  contentSha256: z.string().regex(/^[0-9a-f]{64}$/),
  declaredSha256: z.string().regex(/^[0-9a-f]{64}$/),
  compatibleSnapshots: z.array(z.string()).nonempty(),
});
export type OverlayManifest = z.infer<typeof OverlayManifest>;

export interface OverlayApplicationReceipt {
  applied: boolean;
  source: string;
  commit: string;
  version: string;
  generated: string;
  pinnedAt: string;
  patchedTasks: number;
  addedTasks: string[];
  disabledTasks: string[];
  removedRequirementEdges: Array<{ taskId: string; requirementTaskId: string }>;
  fields: Record<string, string[]>;
  reason?: string;
}

export interface ReconciledTasks {
  tasks: Record<string, TaskType>;
  receipt: OverlayApplicationReceipt;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function referenceId(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  return isRecord(value) && typeof value["id"] === "string" ? value["id"] : undefined;
}

function normalizeObjective(value: Record<string, unknown>): Objective {
  const normalized = { ...value };
  if (Array.isArray(value["maps"])) {
    normalized["maps"] = value["maps"].map(referenceId).filter((id): id is string => Boolean(id));
  }
  const task = referenceId(value["task"]);
  if (task) normalized["task"] = task;
  return normalized as Objective;
}

function normalizeTraderRequirement(value: Record<string, unknown>): TraderRequirement {
  const trader = referenceId(value["trader"]);
  return { ...value, ...(trader ? { trader } : {}) } as TraderRequirement;
}

function normalizeRewards(value: Record<string, unknown>, base: TaskType["finishRewards"]): unknown {
  if (!Array.isArray(value["traderStanding"])) return value;
  const baseStanding = base?.traderStanding ?? [];
  return {
    ...value,
    traderStanding: value["traderStanding"].map((entry, index) => {
      if (!isRecord(entry)) return entry;
      const trader = referenceId(entry["trader"]) ?? baseStanding[index]?.trader;
      if (!trader) throw new Error(`Overlay traderStanding[${index}] has no canonical trader id`);
      return { ...entry, trader };
    }),
  };
}

function mergeTraderRequirements(
  base: TraderRequirement[],
  patches: Record<string, unknown>[],
): TraderRequirement[] {
  if (patches.length === 0) return [];
  const merged = new Map<string, TraderRequirement>();
  for (const requirement of base) {
    const id = isRecord(requirement) && typeof requirement["id"] === "string" ? requirement["id"] : undefined;
    if (id) merged.set(id, requirement);
  }
  for (const raw of patches) {
    const patch = normalizeTraderRequirement(raw);
    const id = isRecord(patch) && typeof patch["id"] === "string" ? patch["id"] : undefined;
    if (!id) throw new Error("Overlay trader requirement has no merge id");
    merged.set(id, { ...merged.get(id), ...patch });
  }
  return [...merged.values()];
}

function applyTaskPatch(base: TaskType, patch: z.infer<typeof TaskPatch>): TaskType {
  const result: Record<string, unknown> = { ...base };
  for (const [field, value] of Object.entries(patch)) {
    if (["disabled", "objectives", "objectivesAdd", "taskRequirements", "traderRequirements", "finishRewards"].includes(field)) continue;
    result[field] = field === "map" ? referenceId(value) ?? null : value;
  }
  if (patch.taskRequirements) {
    result["taskRequirements"] = patch.taskRequirements.map((requirement) => ({
      task: requirement.task.id,
      status: requirement.status,
    }));
  }
  if (patch.traderRequirements) {
    result["traderRequirements"] = mergeTraderRequirements(base.traderRequirements, patch.traderRequirements);
  }
  const objectives = base.objectives.map((objective) => {
    const objectivePatch = patch.objectives?.[objective.id];
    return objectivePatch ? normalizeObjective({ ...objective, ...objectivePatch }) : objective;
  });
  result["objectives"] = [...objectives, ...(patch.objectivesAdd ?? []).map(normalizeObjective)];
  if (patch.finishRewards) result["finishRewards"] = normalizeRewards(patch.finishRewards, base.finishRewards);
  return Task.parse(result);
}

function normalizeTaskAddition(addition: z.infer<typeof TaskAddition>): TaskType {
  const trader = referenceId(addition.trader);
  if (!trader) throw new Error(`Overlay task addition ${addition.id} has no canonical trader id`);
  const raw: Record<string, unknown> = {
    ...addition,
    trader,
    map: referenceId(addition["map"]) ?? null,
    taskRequirements: (addition.taskRequirements ?? []).map((requirement) => ({
      task: requirement.task.id,
      status: requirement.status,
    })),
    traderRequirements: (addition.traderRequirements ?? []).map(normalizeTraderRequirement),
    objectives: addition.objectives.map(normalizeObjective),
  };
  if (addition.finishRewards) raw["finishRewards"] = normalizeRewards(addition.finishRewards, undefined);
  return Task.parse(raw);
}

function patchFieldPaths(patch: z.infer<typeof TaskPatch>): string[] {
  const fields = Object.keys(patch).filter((field) => field !== "disabled" && field !== "objectives");
  for (const [objectiveId, objectivePatch] of Object.entries(patch.objectives ?? {})) {
    fields.push(...Object.keys(objectivePatch).map((field) => `objectives.${objectiveId}.${field}`));
  }
  return fields.sort();
}

function applyPatchSet(
  tasks: Record<string, TaskType>,
  patches: Record<string, z.infer<typeof TaskPatch>>,
  fields: Record<string, string[]>,
  disabled: Set<string>,
): number {
  let applied = 0;
  for (const [taskId, patch] of Object.entries(patches)) {
    if (patch.disabled) {
      if (tasks[taskId]) disabled.add(taskId);
      delete tasks[taskId];
      continue;
    }
    const task = tasks[taskId];
    if (!task) continue;
    tasks[taskId] = applyTaskPatch(task, patch);
    fields[taskId] = [...new Set([...(fields[taskId] ?? []), ...patchFieldPaths(patch)])].sort();
    applied += 1;
  }
  return applied;
}

function applyAdditions(
  tasks: Record<string, TaskType>,
  additions: Record<string, z.infer<typeof TaskAddition>>,
  added: Set<string>,
  fields: Record<string, string[]>,
): void {
  for (const addition of Object.values(additions)) {
    if (tasks[addition.id]) continue;
    tasks[addition.id] = normalizeTaskAddition(addition);
    added.add(addition.id);
    fields[addition.id] = Object.keys(addition).sort();
  }
}

function applyEnglishLocale(
  tasks: Record<string, TaskType>,
  overlay: PinnedOverlay,
  fields: Record<string, string[]>,
): void {
  for (const [taskId, patch] of Object.entries(overlay.locales["en"]?.tasks ?? {})) {
    const task = tasks[taskId];
    if (!task) continue;
    const objectives = isRecord(patch["objectives"]) ? patch["objectives"] : {};
    tasks[taskId] = Task.parse({
      ...task,
      ...Object.fromEntries(Object.entries(patch).filter(([field]) => field !== "objectives")),
      objectives: task.objectives.map((objective) => {
        const objectivePatch = objectives[objective.id];
        return isRecord(objectivePatch) ? { ...objective, ...objectivePatch } : objective;
      }),
    });
    fields[taskId] = [...new Set([...(fields[taskId] ?? []), ...Object.keys(patch).map((field) => `locale.en.${field}`)])].sort();
  }
}

function removeDisabledRequirements(
  tasks: Record<string, TaskType>,
  disabled: Set<string>,
): Array<{ taskId: string; requirementTaskId: string }> {
  const removed: Array<{ taskId: string; requirementTaskId: string }> = [];
  for (const task of Object.values(tasks)) {
    task.taskRequirements = task.taskRequirements.filter((requirement) => {
      if (!disabled.has(requirement.task)) return true;
      removed.push({ taskId: task.id, requirementTaskId: requirement.task });
      return false;
    });
  }
  return removed;
}

export function loadOverlayManifest(): OverlayManifest {
  return OverlayManifest.parse(JSON.parse(readFileSync(join(overlayDir(), "manifest.json"), "utf8")));
}

export function verifyOverlayText(text: string, manifest: OverlayManifest): PinnedOverlay {
  const hash = createHash("sha256").update(text).digest("hex");
  if (hash !== manifest.contentSha256) throw new Error(`Overlay content hash mismatch: ${hash}`);
  const overlay = PinnedOverlay.parse(JSON.parse(text));
  if (overlay.$meta.version !== manifest.overlayVersion || overlay.$meta.generated !== manifest.generated) {
    throw new Error("Overlay metadata does not match its pin manifest");
  }
  if (overlay.$meta.sha256 !== manifest.declaredSha256) throw new Error("Overlay declared hash does not match its pin manifest");
  return overlay;
}

export function loadPinnedOverlay(): { manifest: OverlayManifest; overlay: PinnedOverlay } {
  const manifest = loadOverlayManifest();
  const file = join(overlayDir(), "overlay.json");
  if (!existsSync(file)) throw new Error(`Pinned overlay artifact is missing: ${file}; run corepack pnpm overlay:pin`);
  return { manifest, overlay: verifyOverlayText(readFileSync(file, "utf8"), manifest) };
}

export function reconcileTasks(
  baseTasks: Record<string, TaskType>,
  mode: GameMode,
  snapshotVersion: string,
  pinned: { manifest: OverlayManifest; overlay: PinnedOverlay },
): ReconciledTasks {
  const { manifest, overlay } = pinned;
  const receipt: OverlayApplicationReceipt = {
    applied: manifest.compatibleSnapshots.includes(snapshotVersion),
    source: manifest.source,
    commit: manifest.commit,
    version: manifest.overlayVersion,
    generated: manifest.generated,
    pinnedAt: manifest.pinnedAt,
    patchedTasks: 0,
    addedTasks: [],
    disabledTasks: [],
    removedRequirementEdges: [],
    fields: {},
  };
  if (!receipt.applied) {
    return { tasks: baseTasks, receipt: { ...receipt, reason: `overlay is not pinned for snapshot ${snapshotVersion}` } };
  }
  const tasks = { ...baseTasks };
  const disabled = new Set<string>();
  const added = new Set<string>();
  receipt.patchedTasks += applyPatchSet(tasks, overlay.tasks, receipt.fields, disabled);
  applyAdditions(tasks, overlay.tasksAdd, added, receipt.fields);
  const modeOverlay = overlay.modes[mode];
  receipt.patchedTasks += applyPatchSet(tasks, modeOverlay?.tasks ?? {}, receipt.fields, disabled);
  applyAdditions(tasks, modeOverlay?.tasksAdd ?? {}, added, receipt.fields);
  applyEnglishLocale(tasks, overlay, receipt.fields);
  receipt.removedRequirementEdges = removeDisabledRequirements(tasks, disabled);
  for (const edge of receipt.removedRequirementEdges) {
    receipt.fields[edge.taskId] = [
      ...new Set([...(receipt.fields[edge.taskId] ?? []), "taskRequirements.removedDisabled"]),
    ].sort();
  }
  receipt.addedTasks = [...added].sort();
  receipt.disabledTasks = [...disabled].sort();
  return { tasks, receipt };
}

export function reconcilePrestige(base: unknown, overlay: PinnedOverlay): Record<string, unknown>[] {
  if (!Array.isArray(base)) return [];
  return base.map((value) => {
    if (!isRecord(value) || typeof value["id"] !== "string") return value as Record<string, unknown>;
    const patch = overlay.prestige[value["id"]];
    if (!patch) return value;
    const conditionPatches = isRecord(patch["conditions"]) ? patch["conditions"] : {};
    const remaining = new Map(Object.entries(conditionPatches));
    const conditions = Array.isArray(value["conditions"])
      ? value["conditions"].map((condition) => {
          if (!isRecord(condition) || typeof condition["id"] !== "string") return condition;
          const conditionPatch = remaining.get(condition["id"]);
          remaining.delete(condition["id"]);
          return isRecord(conditionPatch) ? { ...condition, ...conditionPatch } : condition;
        })
      : [];
    conditions.push(...[...remaining].map(([id, condition]) => ({ id, ...(isRecord(condition) ? condition : {}) })));
    return { ...value, ...patch, conditions };
  });
}

export function storyDatasetFromOverlay(legacy: StoryDataset, overlay: PinnedOverlay): StoryDataset {
  return parseStoryDataset({
    ...legacy,
    gameVersion: `overlay-${overlay.$meta.version}`,
    attribution: `${legacy.attribution}; tarkov-data-overlay ${overlay.$meta.version}`,
    chapters: Object.values(overlay.storyChapters)
      .sort((left, right) => left.order - right.order)
      .map((chapter) => ({
        id: chapter.id,
        name: chapter.name,
        sourceTaskId: chapter.chapterQuestId,
        wikiPage: chapter.wikiLink,
        order: chapter.order,
        ...(chapter.description ? { description: chapter.description } : {}),
        ...(chapter.notes ? { notes: chapter.notes } : {}),
        ...(chapter.activation?.summary ? { activation: chapter.activation.summary } : {}),
        ...(chapter.autoStart ? { autoStart: true } : {}),
        requirements: chapter.chapterRequirements.map((requirement) => requirement.id),
        questUnlocks: chapter.questUnlocks.map((quest) => quest.id),
        stages: chapter.objectives.map((objective) => {
          const caseOption = chapter.id === "falling-skies"
            ? objective.description === "Hand over the armored case to Prapor"
              ? "give_prapor"
              : objective.description === "Keep the armored case for yourself"
                ? "keep_case"
                : null
            : null;
          return {
            id: objective.id,
            name: objective.description,
            sourceTaskId: objective.sourceQuestId ?? chapter.chapterQuestId,
            sourceObjectiveId: objective.id,
            sourceObjectiveKind: objective.sourceQuestId ? "storyQuestObjective" as const : "storyObjective" as const,
            maps: objective.maps?.map((map) => map.id),
            optional: objective.type === "optional",
            mutuallyExclusiveWith: objective.mutuallyExclusiveWith,
            endingId: objective.endingId,
            unlocks: objective.unlocks,
            ...(caseOption ? {
              decision: "falling_skies_case",
              condition: { decision: "falling_skies_case", option: caseOption },
            } : {}),
          };
        }),
      })),
  });
}
