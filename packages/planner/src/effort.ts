import type { Task } from "@tac/data-core";

export interface ObjectiveProgress {
  count: number;
  complete: boolean;
}

export interface ProgressTarget {
  id: string;
  description: string;
  maps: string[];
  current: number;
  target: number;
  estimatedRaids: number;
  baselineRaids: number;
  observed?: {
    source: "objective" | "map";
    attempts: number;
    advances: number;
    smoothedHitRate: number;
  };
}

export interface EffortSample {
  attempts: number;
  advances: number;
  lastObservedAt: string;
}

export interface EffortCalibration {
  enabled: boolean;
  minimumSamples: number;
  objectives: Readonly<Record<string, EffortSample>>;
  maps: Readonly<Record<string, EffortSample>>;
  mapName?: (mapId: string) => string;
}

export interface TaskEffort {
  intent: "complete" | "progress";
  estimatedRaids: number;
  targets: ProgressTarget[];
  feasibility: {
    confidence: "high" | "medium" | "low";
    bottleneck: string | null;
    constraints: string[];
    basis: string;
    calibration: {
      enabled: boolean;
      applied: boolean;
      samples: number;
      lastObservedAt: string | null;
    };
  };
}

const RAID_OBJECTIVES = new Set([
  "visit",
  "shoot",
  "extract",
  "findQuestItem",
  "findItem",
  "plantItem",
  "plantQuestItem",
  "mark",
  "useItem",
]);

function objectiveLabel(type: string): string {
  const labels: Record<string, string> = {
    visit: "Visit the objective",
    shoot: "Eliminate targets",
    extract: "Survive and extract",
    findQuestItem: "Retrieve the quest item",
    findItem: "Find required items",
    plantItem: "Plant required items",
    plantQuestItem: "Plant the quest item",
    mark: "Mark the objectives",
    useItem: "Use the required item",
  };
  return labels[type] ?? "Progress the objective";
}

function raidsFor(type: string, remaining: number): number {
  if (type === "shoot") return Math.ceil(remaining / 3);
  if (type === "extract") return remaining;
  return 1;
}

function observedSample(
  objectiveId: string,
  map: string | null | undefined,
  calibration: EffortCalibration | undefined,
): { source: "objective" | "map"; sample: EffortSample } | null {
  if (!calibration?.enabled) return null;
  const objective = calibration.objectives[objectiveId];
  if (objective && objective.attempts >= calibration.minimumSamples) {
    return { source: "objective", sample: objective };
  }
  const mapped = map ? calibration.maps[map] : undefined;
  return mapped && mapped.attempts >= calibration.minimumSamples
    ? { source: "map", sample: mapped }
    : null;
}

function calibratedRaids(baseline: number, sample: EffortSample): { raids: number; hitRate: number } {
  const hitRate = (sample.advances + 1) / (sample.attempts + 2);
  return { raids: Math.min(99, Math.max(baseline, Math.ceil(baseline / hitRate))), hitRate };
}

function objectiveConstraints(
  objective: Record<string, unknown>,
  mapName: (mapId: string) => string = (mapId) => mapId,
): string[] {
  const constraints: string[] = [];
  const maps = Array.isArray(objective["maps"]) ? objective["maps"] : [];
  if (maps.length > 0) constraints.push(`Map: ${maps.map(String).map(mapName).join(" / ")}`);

  if (objective["type"] === "extract" || objective["survive"] === true) {
    constraints.push("Survival and extraction required");
  }

  const distance = objective["distance"];
  if (typeof distance === "number" && distance > 0) constraints.push(`Distance: ${distance}m+`);

  const weapons = Array.isArray(objective["usingWeapon"]) ? objective["usingWeapon"] : [];
  if (weapons.length > 0) constraints.push("Specific weapon and compatible ammo required");

  const weaponMods = Array.isArray(objective["usingWeaponMods"]) ? objective["usingWeaponMods"] : [];
  if (weaponMods.length > 0) constraints.push("Specific weapon build/mods required");

  const wearing = Array.isArray(objective["wearing"]) ? objective["wearing"] : [];
  if (wearing.length > 0) constraints.push("Required equipment must be owned and equipped");

  const excluded = Array.isArray(objective["notWearing"]) ? objective["notWearing"] : [];
  if (excluded.length > 0) constraints.push("Forbidden equipment constraint");

  const bodyParts = Array.isArray(objective["bodyParts"]) ? objective["bodyParts"] : [];
  if (bodyParts.length > 0) constraints.push(`Hit zone: ${bodyParts.join(" / ")}`);

  if (typeof objective["timeFromHour"] === "number" || typeof objective["timeUntilHour"] === "number") {
    constraints.push("Time-window restricted");
  }
  return constraints;
}

export function analyzeTaskEffort(
  task: Task,
  progress: ReadonlyMap<string, ObjectiveProgress> = new Map(),
  calibration?: EffortCalibration,
  selectedMap?: string,
): TaskEffort {
  const targets: ProgressTarget[] = [];
  const constraints = new Set<string>();
  let extractRaids = 0;
  let otherRaids = 1;
  let bottleneck: { description: string; raids: number } | null = null;
  let appliedSamples = 0;
  let lastObservedAt: string | null = null;

  for (const objective of task.objectives) {
    if (!RAID_OBJECTIVES.has(objective.type)) continue;
    if (selectedMap && objective.maps?.length && !objective.maps.includes(selectedMap)) continue;
    const state = progress.get(objective.id);
    if (state?.complete) continue;
    const raw = objective as typeof objective & { count?: number };
    const target = Math.max(1, raw.count ?? 1);
    const current = Math.min(target, Math.max(0, state?.count ?? 0));
    const remaining = Math.max(1, target - current);
    const baseline = raidsFor(objective.type, remaining);
    const observed = observedSample(objective.id, task.map ?? selectedMap, calibration);
    const calibrated = observed ? calibratedRaids(baseline, observed.sample) : null;
    const estimate = calibrated?.raids ?? baseline;
    if (observed) {
      appliedSamples += observed.sample.attempts;
      if (!lastObservedAt || observed.sample.lastObservedAt > lastObservedAt) {
        lastObservedAt = observed.sample.lastObservedAt;
      }
    }
    for (const constraint of objectiveConstraints(raw, calibration?.mapName)) constraints.add(constraint);
    if (objective.type === "extract") extractRaids += estimate;
    else otherRaids = Math.max(otherRaids, estimate);
    const description =
      objective.description && !/^[0-9a-f]{24}$/i.test(objective.description)
        ? objective.description
        : objectiveLabel(objective.type);
    if (!bottleneck || estimate > bottleneck.raids) bottleneck = { description, raids: estimate };
    targets.push({
      id: objective.id,
      description,
      maps: objective.maps ?? [],
      current,
      target,
      estimatedRaids: estimate,
      baselineRaids: baseline,
      ...(observed && calibrated
        ? {
            observed: {
              source: observed.source,
              attempts: observed.sample.attempts,
              advances: observed.sample.advances,
              smoothedHitRate: Number(calibrated.hitRate.toFixed(3)),
            },
          }
        : {}),
    });
  }

  const estimatedRaids = Math.max(1, extractRaids, otherRaids);
  const hasObservedProgress = targets.some((target) => target.current > 0);
  const confidence =
    constraints.size > 1 ? "low" : hasObservedProgress ? "medium" : estimatedRaids === 1 ? "high" : "medium";
  return {
    intent: estimatedRaids > 1 ? "progress" : "complete",
    estimatedRaids,
    targets,
    feasibility: {
      confidence,
      bottleneck: bottleneck?.description ?? null,
      constraints: [...constraints],
      basis:
        appliedSamples > 0
          ? "Objective counts adjusted by review-confirmed expected-versus-actual history."
          : calibration?.enabled
            ? `Objective baseline; no matching history has reached ${calibration.minimumSamples} reviewed attempts.`
            : "Objective counts and conservative baseline pace; personal calibration is awaiting confirmation.",
      calibration: {
        enabled: calibration?.enabled ?? false,
        applied: appliedSamples > 0,
        samples: appliedSamples,
        lastObservedAt,
      },
    },
  };
}
