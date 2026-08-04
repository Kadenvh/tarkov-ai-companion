import type { RaidObservation } from "../api/types";

export type ReviewFilter = "backlog" | "all" | "reviewed" | "incomplete";

export interface LedgerSummary {
  completed: number;
  incomplete: number;
  reviewed: number;
  backlog: number;
  recent7d: number;
  averageDurationMin: number | null;
  decidedOutcomes: number;
  decidedSurvivalRate: number | null;
  objectiveEvidenceRate: number;
}

export function completedRaids(observations: RaidObservation[]): RaidObservation[] {
  return observations.filter((raid) => raid.endedAt !== null);
}

export function needsReview(raid: RaidObservation): boolean {
  return raid.endedAt !== null && (raid.outcome === "unknown" || raid.annotation === null);
}

export function summarizeLedger(observations: RaidObservation[]): LedgerSummary {
  const completed = completedRaids(observations);
  const reviewed = completed.filter((raid) => raid.annotation !== null).length;
  const decided = completed.filter((raid) => raid.outcome !== "unknown");
  const durations = completed.flatMap((raid) => raid.durationSec === null ? [] : [raid.durationSec]);
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  return {
    completed: completed.length,
    incomplete: observations.length - completed.length,
    reviewed,
    backlog: completed.filter(needsReview).length,
    recent7d: completed.filter((raid) => Date.parse(raid.endedAt!) >= sevenDaysAgo).length,
    averageDurationMin: durations.length
      ? Math.round(durations.reduce((sum, seconds) => sum + seconds, 0) / durations.length / 60)
      : null,
    decidedOutcomes: decided.length,
    decidedSurvivalRate: decided.length
      ? decided.filter((raid) => raid.outcome === "survived").length / decided.length
      : null,
    objectiveEvidenceRate: completed.length
      ? completed.filter((raid) => raid.evidence.questEvents > 0).length / completed.length
      : 0,
  };
}

export function filterObservations(
  observations: RaidObservation[],
  opts: { filter: ReviewFilter; map: string; query: string },
): RaidObservation[] {
  const query = opts.query.trim().toLowerCase();
  const candidates = opts.filter === "incomplete"
    ? observations.filter((raid) => raid.endedAt === null)
    : completedRaids(observations);
  return candidates.filter((raid) => {
    if (opts.filter === "backlog" && !needsReview(raid)) return false;
    if (opts.filter === "reviewed" && raid.annotation === null) return false;
    if (opts.map && raid.map !== opts.map) return false;
    if (!query) return true;
    const text = [raid.map, raid.annotation?.notes, ...(raid.annotation?.tags ?? [])]
      .filter(Boolean).join(" ").toLowerCase();
    return text.includes(query);
  });
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function ledgerCsv(observations: RaidObservation[]): string {
  const header = ["id", "map", "mode", "startedAt", "endedAt", "durationSec", "outcome", "raidXp", "objectivesAdvanced", "tags", "notes", "questEvents", "positions", "perfSamples"];
  const rows = completedRaids(observations).map((raid) => [
    raid.id, raid.map, raid.mode, raid.startedAt, raid.endedAt, raid.durationSec, raid.outcome,
    raid.annotation?.raidXp,
    raid.annotation?.objectivesAdvanced.join(" | "), raid.annotation?.tags.join(" | "),
    raid.annotation?.notes, raid.evidence.questEvents,
    raid.evidence.positions, raid.evidence.perfSamples,
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}
