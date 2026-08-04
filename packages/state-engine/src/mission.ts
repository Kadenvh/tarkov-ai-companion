import type { DatabaseSync } from "node:sqlite";

export interface EffortSample {
  attempts: number;
  advances: number;
  lastObservedAt: string;
}

export interface MissionEvidence {
  capturedPlanRaids: number;
  reviewedPlannedRaids: number;
  plannedRaids: number;
  reviewCoverage: number;
  planHits: number;
  planHitRate: number | null;
  objectiveOpportunities: number;
  objectiveAdvances: number;
  objectiveHitRate: number | null;
  averageAdvancesPerReviewedRaid: number | null;
  lowConfidence: boolean;
  lastReviewedAt: string | null;
  objectives: Record<string, EffortSample>;
  tasks: Record<string, EffortSample>;
  maps: Record<string, EffortSample>;
  history: MissionHistoryRow[];
  bottlenecks: MissionBottleneck[];
}

export interface MissionHistoryRow {
  raidId: number;
  map: string;
  outcome: string;
  reviewedAt: string;
  expectedObjectives: number;
  objectivesAdvanced: number;
  hit: boolean;
  objectiveHitRate: number;
}

export interface MissionBottleneck {
  kind: "map" | "task";
  id: string;
  name: string;
  attempts: number;
  advances: number;
  hitRate: number;
  smoothedHitRate: number;
  lowConfidence: boolean;
  lastObservedAt: string;
}

function recordSample(
  samples: Map<string, EffortSample>,
  key: string,
  advanced: boolean,
  observedAt: string,
): void {
  const current = samples.get(key) ?? { attempts: 0, advances: 0, lastObservedAt: observedAt };
  current.attempts++;
  if (advanced) current.advances++;
  if (observedAt > current.lastObservedAt) current.lastObservedAt = observedAt;
  samples.set(key, current);
}

function toRecord(samples: Map<string, EffortSample>): Record<string, EffortSample> {
  return Object.fromEntries([...samples].sort(([a], [b]) => a.localeCompare(b)));
}

interface MissionRow {
  raid_id: number;
  outcome: string;
  updated_at: string | null;
  objectives_advanced: string | null;
  plan_data: string;
}

interface PlanData {
  map: string;
  tasks: { taskId: string; name: string; targets: { objectiveId: string }[] }[];
}

function parsePlan(value: string): PlanData | null {
  try {
    const parsed = JSON.parse(value) as Partial<PlanData>;
    return typeof parsed.map === "string" && Array.isArray(parsed.tasks) ? parsed as PlanData : null;
  } catch {
    return null;
  }
}

function parseAdvanced(value: string | null): Set<string> {
  try {
    const parsed = JSON.parse(value ?? "[]") as unknown;
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function expectedObjectives(plan: PlanData): Set<string> {
  return new Set(plan.tasks.flatMap((task) => task.targets.map((target) => target.objectiveId)));
}

function rate(advances: number, attempts: number): number {
  return attempts === 0 ? 0 : Number((advances / attempts).toFixed(3));
}

function bottleneck(
  kind: MissionBottleneck["kind"],
  names: ReadonlyMap<string, string>,
  samples: ReadonlyMap<string, EffortSample>,
): MissionBottleneck[] {
  return [...samples]
    .filter(([, sample]) => sample.attempts >= 2)
    .map(([id, sample]) => ({
      kind,
      id,
      name: names.get(id) ?? id,
      ...sample,
      hitRate: rate(sample.advances, sample.attempts),
      smoothedHitRate: Number(((sample.advances + 1) / (sample.attempts + 2)).toFixed(3)),
      lowConfidence: sample.attempts < 5,
    }))
    .sort((a, b) => a.smoothedHitRate - b.smoothedHitRate || b.attempts - a.attempts || a.name.localeCompare(b.name));
}

/** Review-confirmed expected-vs-actual mission evidence. Unreviewed raids never count as failures. */
export function missionEvidence(
  db: DatabaseSync,
  mapName: (mapId: string) => string = (mapId) => mapId,
): MissionEvidence {
  const objectives = new Map<string, EffortSample>();
  const tasks = new Map<string, EffortSample>();
  const maps = new Map<string, EffortSample>();
  const taskNames = new Map<string, string>();
  const mapNames = new Map<string, string>();
  const rows = db.prepare(`
    SELECT r.id raid_id, r.outcome, a.updated_at, a.objectives_advanced, p.data plan_data
    FROM raids r
    JOIN raid_plan_snapshot p ON p.raid_id = r.id
    LEFT JOIN raid_annotations a ON a.raid_id = r.id
    WHERE r.ended_at IS NOT NULL
  `).all() as unknown as MissionRow[];
  const planned = rows.flatMap((row) => {
    const plan = parsePlan(row.plan_data);
    return plan ? [{ row, plan }] : [];
  });
  const eligible = planned.filter(({ plan }) => expectedObjectives(plan).size > 0);
  const reviewed = eligible.filter(({ row }) => row.updated_at !== null);
  const history: MissionHistoryRow[] = [];
  let objectiveOpportunities = 0;
  let objectiveAdvances = 0;

  for (const { row, plan } of reviewed) {
    const observedAt = row.updated_at!;
    const advanced = parseAdvanced(row.objectives_advanced);
    const expected = expectedObjectives(plan);
    const advancedExpected = [...expected].filter((id) => advanced.has(id));
    objectiveOpportunities += expected.size;
    objectiveAdvances += advancedExpected.length;
    for (const objectiveId of expected) {
      recordSample(objectives, objectiveId, advanced.has(objectiveId), observedAt);
    }
    for (const task of plan.tasks) {
      const targetIds = new Set(task.targets.map((target) => target.objectiveId));
      if (targetIds.size === 0) continue;
      taskNames.set(task.taskId, task.name);
      recordSample(tasks, task.taskId, [...targetIds].some((id) => advanced.has(id)), observedAt);
    }
    if (plan.map) {
      mapNames.set(plan.map, mapName(plan.map));
      recordSample(maps, plan.map, advancedExpected.length > 0, observedAt);
    }
    history.push({
      raidId: row.raid_id,
      map: plan.map,
      outcome: row.outcome,
      reviewedAt: observedAt,
      expectedObjectives: expected.size,
      objectivesAdvanced: advancedExpected.length,
      hit: advancedExpected.length > 0,
      objectiveHitRate: rate(advancedExpected.length, expected.size),
    });
  }

  const lastReviewedAt = reviewed
    .map(({ row }) => row.updated_at!)
    .sort()
    .at(-1) ?? null;
  const planHits = history.filter((raid) => raid.hit).length;
  const bottlenecks = [
    ...bottleneck("map", mapNames, maps),
    ...bottleneck("task", taskNames, tasks),
  ].sort((a, b) => a.smoothedHitRate - b.smoothedHitRate || b.attempts - a.attempts).slice(0, 8);
  return {
    capturedPlanRaids: planned.length,
    reviewedPlannedRaids: reviewed.length,
    plannedRaids: eligible.length,
    reviewCoverage: rate(reviewed.length, eligible.length),
    planHits,
    planHitRate: reviewed.length === 0 ? null : Number((planHits / reviewed.length).toFixed(3)),
    objectiveOpportunities,
    objectiveAdvances,
    objectiveHitRate: objectiveOpportunities === 0 ? null : rate(objectiveAdvances, objectiveOpportunities),
    averageAdvancesPerReviewedRaid: reviewed.length === 0 ? null : Number((objectiveAdvances / reviewed.length).toFixed(2)),
    lowConfidence: reviewed.length < 5,
    lastReviewedAt,
    objectives: toRecord(objectives),
    tasks: toRecord(tasks),
    maps: toRecord(maps),
    history: history.sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt)).slice(-20),
    bottlenecks,
  };
}
