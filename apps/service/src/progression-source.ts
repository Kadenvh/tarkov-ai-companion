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
  /** differences that would move progression BACKWARD — quarantined, see {@link findRegressions} */
  regressions?: {
    total: number;
    shown: ProgressDifference[];
    truncated: boolean;
  };
}

const MAX_DIFFERENCES = 25;

/** Apply counts for a read that was held back — nothing was written. */
export const EMPTY_APPLY_COUNTS: TarkovTrackerApplyCounts = {
  tasks: 0,
  objectives: 0,
  hideout: 0,
  traders: 0,
  level: false,
  faction: false,
};

/**
 * Progression regressions: differences where upstream reports LESS progress
 * than we hold locally — a completed task uncompleted, a failed task
 * un-failed, or an objective counter moving down.
 *
 * These matter because progression is monotonic in normal play, so a regression
 * is either a deliberate manual correction in TarkovTracker or a symptom of
 * upstream corruption. On 2026-08-06 the latter happened for real: TarkovMonitor
 * 2.0.x has no seasonal gating on its TarkovTracker writes and sends no game
 * mode, so a PvP token bound to a seasonal profile id wrote KORD seasonal task
 * states onto the account's PvP row, silently uncompleting real main-profile
 * tasks. Seasonal reuses identical task ids, so no content check can tell those
 * apart — only the direction of travel is suspicious. We therefore quarantine
 * regressions and require an explicit apply rather than mirroring them.
 */
export function findRegressions(differences: ProgressDifference[]): ProgressDifference[] {
  return differences.filter((d) => {
    if (d.local.complete && !d.upstream.complete) return true;
    if (d.local.failed === true && d.upstream.failed !== true && !d.upstream.complete) return true;
    const localCount = d.local.count ?? 0;
    const upstreamCount = d.upstream.count ?? 0;
    return upstreamCount < localCount;
  });
}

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
    ...(() => {
      const regressions = findRegressions(differences);
      return regressions.length === 0
        ? {}
        : {
            regressions: {
              total: regressions.length,
              shown: regressions.slice(0, MAX_DIFFERENCES),
              truncated: regressions.length > MAX_DIFFERENCES,
            },
          };
    })(),
  };
}
