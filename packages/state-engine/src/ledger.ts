import type { DatabaseSync } from "node:sqlite";
import type { RaidRow } from "./journal.js";
import type { RaidOutcome } from "./events.js";
import { listRaids, setRaidOutcome } from "./journal.js";

export interface RaidAnnotation {
  raidXp: number | null;
  notes: string | null;
  tags: string[];
  objectivesAdvanced: string[];
  updatedAt: string;
}

export interface RaidObservation extends RaidRow {
  schemaVersion: 1;
  evidence: {
    positions: number;
    questEvents: number;
    perfSamples: number;
    connectorReadings: number;
    raidPulses: number;
  };
  annotation: RaidAnnotation | null;
  plan: RaidPlanSnapshot | null;
}

export interface RaidPlanSnapshot {
  hash: string;
  capturedAt: string;
  map: string;
  tasks: {
    taskId: string;
    name: string;
    targets: { objectiveId: string; description: string; current: number; target: number }[];
  }[];
}

export interface LedgerCoverage {
  raids: number;
  completedRaids: number;
  incompleteRaids: number;
  recent7d: number;
  decidedOutcomes: number;
  annotated: number;
  reviewBacklog: number;
  withCompleteLifecycle: number;
  withQuestEvidence: number;
  withPositions: number;
  withPerformance: number;
  outcomeCoverage: number;
  annotationCoverage: number;
}

export type RaidAnnotationInput = Omit<RaidAnnotation, "updatedAt">;
export interface RaidReviewInput extends RaidAnnotationInput {
  outcome: RaidOutcome;
  durationSec: number | null;
}

interface CountRow {
  positions: number;
  quest_events: number;
  perf_samples: number;
  connector_readings: number;
  raid_pulses: number;
}

interface AnnotationRow {
  raid_xp: number | null;
  notes: string | null;
  tags: string;
  objectives_advanced: string;
  updated_at: string;
}

function parseTags(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((tag): tag is string => typeof tag === "string") : [];
  } catch {
    return [];
  }
}

function readAnnotation(db: DatabaseSync, raidId: number): RaidAnnotation | null {
  const row = db.prepare("SELECT * FROM raid_annotations WHERE raid_id = ?").get(raidId) as
    | AnnotationRow
    | undefined;
  if (!row) return null;
  return {
    raidXp: row.raid_xp,
    notes: row.notes,
    tags: parseTags(row.tags),
    objectivesAdvanced: parseTags(row.objectives_advanced),
    updatedAt: row.updated_at,
  };
}

function readPlanSnapshot(db: DatabaseSync, raidId: number): RaidPlanSnapshot | null {
  const row = db.prepare("SELECT plan_hash, captured_at, data FROM raid_plan_snapshot WHERE raid_id = ?")
    .get(raidId) as { plan_hash: string; captured_at: string; data: string } | undefined;
  if (!row) return null;
  try {
    const data = JSON.parse(row.data) as Omit<RaidPlanSnapshot, "hash" | "capturedAt">;
    return { hash: row.plan_hash, capturedAt: row.captured_at, ...data };
  } catch {
    return null;
  }
}

export function saveRaidPlanSnapshot(
  db: DatabaseSync,
  raidId: number,
  snapshot: RaidPlanSnapshot,
): void {
  const { hash, capturedAt, ...data } = snapshot;
  db.prepare(`
    INSERT INTO raid_plan_snapshot (raid_id, plan_hash, captured_at, data)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(raid_id) DO UPDATE SET
      plan_hash = excluded.plan_hash,
      captured_at = excluded.captured_at,
      data = excluded.data
  `).run(raidId, hash, capturedAt, JSON.stringify(data));
}

function evidenceCounts(db: DatabaseSync, raid: RaidRow): RaidObservation["evidence"] {
  const row = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM positions WHERE raid_id = ?) positions,
      (SELECT COUNT(*) FROM quest_events WHERE ts BETWEEN ? AND ?) quest_events,
      (SELECT COUNT(*) FROM perf_samples WHERE raid_id = ?) perf_samples,
      (SELECT COUNT(*) FROM connector_reading WHERE raid_id = ?) connector_readings,
      (SELECT COUNT(*) FROM raid_pulses WHERE raid_id = ?) raid_pulses
  `).get(
    raid.id,
    raid.startedAt ?? raid.queuedAt ?? "",
    raid.endedAt ?? raid.startedAt ?? raid.queuedAt ?? "",
    raid.id,
    raid.id,
    raid.id,
  ) as unknown as CountRow;
  return {
    positions: row.positions,
    questEvents: row.quest_events,
    perfSamples: row.perf_samples,
    connectorReadings: row.connector_readings,
    raidPulses: row.raid_pulses,
  };
}

export function listRaidObservations(
  db: DatabaseSync,
  opts: { limit?: number } = {},
): RaidObservation[] {
  return listRaids(db, opts).map((raid) => ({
    ...raid,
    schemaVersion: 1,
    evidence: evidenceCounts(db, raid),
    annotation: readAnnotation(db, raid.id),
    plan: readPlanSnapshot(db, raid.id),
  }));
}

export function annotateRaid(
  db: DatabaseSync,
  raidId: number,
  input: RaidAnnotationInput,
): RaidObservation | null {
  const exists = db.prepare("SELECT 1 present FROM raids WHERE id = ?").get(raidId) as { present: number } | undefined;
  if (!exists) return null;
  const updatedAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO raid_annotations (
      raid_id, raid_xp, notes, tags, objectives_advanced, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(raid_id) DO UPDATE SET
      raid_xp = excluded.raid_xp,
      notes = excluded.notes,
      tags = excluded.tags,
      objectives_advanced = excluded.objectives_advanced,
      updated_at = excluded.updated_at
  `).run(
    raidId,
    input.raidXp,
    input.notes,
    JSON.stringify(input.tags),
    JSON.stringify(input.objectivesAdvanced),
    updatedAt,
  );
  return listRaidObservations(db, { limit: 100_000 }).find((raid) => raid.id === raidId) ?? null;
}

export function reviewRaid(
  db: DatabaseSync,
  raidId: number,
  input: RaidReviewInput,
): RaidObservation | null {
  db.exec("BEGIN IMMEDIATE");
  try {
    if (!setRaidOutcome(db, raidId, input.outcome)) {
      db.exec("ROLLBACK");
      return null;
    }
    if (input.durationSec !== null) {
      db.prepare("UPDATE raids SET duration_sec = ? WHERE id = ?").run(input.durationSec, raidId);
    }
    const { outcome: _outcome, durationSec: _durationSec, ...annotation } = input;
    const observation = annotateRaid(db, raidId, annotation);
    db.exec("COMMIT");
    return observation ? { ...observation, outcome: input.outcome } : null;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function ledgerCoverage(db: DatabaseSync): LedgerCoverage {
  const observations = listRaidObservations(db);
  const raids = observations.length;
  const completed = observations.filter((raid) => raid.endedAt !== null);
  const ratio = (count: number): number => (raids === 0 ? 0 : Number((count / raids).toFixed(3)));
  const decidedOutcomes = completed.filter((raid) => raid.outcome !== "unknown").length;
  const annotated = completed.filter((raid) => raid.annotation !== null).length;
  const withCompleteLifecycle = completed.filter((raid) =>
    raid.map !== null
    && raid.queuedAt !== null
    && raid.startedAt !== null
    && raid.durationSec !== null,
  ).length;
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  return {
    raids,
    completedRaids: completed.length,
    incompleteRaids: raids - completed.length,
    recent7d: completed.filter((raid) => Date.parse(raid.endedAt!) >= sevenDaysAgo).length,
    decidedOutcomes,
    annotated,
    reviewBacklog: completed.filter((raid) => raid.outcome === "unknown" || raid.annotation === null).length,
    withCompleteLifecycle,
    withQuestEvidence: completed.filter((raid) => raid.evidence.questEvents > 0).length,
    withPositions: observations.filter((raid) => raid.evidence.positions > 0).length,
    withPerformance: observations.filter((raid) => raid.evidence.perfSamples > 0).length,
    outcomeCoverage: completed.length === 0 ? 0 : Number((decidedOutcomes / completed.length).toFixed(3)),
    annotationCoverage: completed.length === 0 ? 0 : Number((annotated / completed.length).toFixed(3)),
  };
}
