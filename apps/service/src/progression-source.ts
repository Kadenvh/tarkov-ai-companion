import type { ProfileStore, TarkovTrackerApplyCounts, TarkovTrackerProgress } from "@tac/state-engine";

export interface ProgressDifference {
  kind: "task" | "objective";
  id: string;
  local: { complete: boolean; failed?: boolean; count?: number };
  upstream: { complete: boolean; failed?: boolean; count?: number };
}

export interface ProgressReconciliation {
  source: "tarkovtracker";
  authority: "upstream";
  writeOwner: "tarkovmonitor";
  observedAt: string;
  fromCache: boolean;
  applied: TarkovTrackerApplyCounts;
  differences: {
    total: number;
    shown: ProgressDifference[];
    truncated: boolean;
  };
}

const MAX_DIFFERENCES = 25;

export function findProgressDifferences(
  store: ProfileStore,
  progress: TarkovTrackerProgress,
): ProgressDifference[] {
  const differences: ProgressDifference[] = [];

  for (const task of progress.tasksProgress) {
    if (task.invalid) continue;
    const local = store.getTask(task.id);
    if (!local) continue;
    const upstream = { complete: task.complete ?? false, failed: task.failed ?? false };
    if (local.complete === upstream.complete && local.failed === upstream.failed) continue;
    differences.push({
      kind: "task",
      id: task.id,
      local: { complete: local.complete, failed: local.failed },
      upstream,
    });
  }

  const objectives = new Map(store.getObjectives().map((row) => [row.objectiveId, row]));
  for (const objective of progress.taskObjectivesProgress) {
    if (objective.invalid) continue;
    const local = objectives.get(objective.id);
    if (!local) continue;
    const upstream = { complete: objective.complete ?? false, count: objective.count ?? 0 };
    if (local.complete === upstream.complete && local.count === upstream.count) continue;
    differences.push({
      kind: "objective",
      id: objective.id,
      local: { complete: local.complete, count: local.count },
      upstream,
    });
  }

  return differences;
}

export function createReconciliation(
  applied: TarkovTrackerApplyCounts,
  differences: ProgressDifference[],
  fromCache: boolean,
  observedAt = new Date().toISOString(),
): ProgressReconciliation {
  return {
    source: "tarkovtracker",
    authority: "upstream",
    writeOwner: "tarkovmonitor",
    observedAt,
    fromCache,
    applied,
    differences: {
      total: differences.length,
      shown: differences.slice(0, MAX_DIFFERENCES),
      truncated: differences.length > MAX_DIFFERENCES,
    },
  };
}
