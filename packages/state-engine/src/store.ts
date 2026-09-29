import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { GameMode, SessionMode, isGameMode } from "@tac/shared";
import { dataLocalDir } from "@tac/data-core";
import { openDatabase } from "./db.js";
import { EngineEmitter, type EngineEventMap, type RaidOutcome } from "./events.js";
import type { RaidDraft } from "./logs/raids.js";

/**
 * ProfileStore — the per-profile player model (SPEC M2.1), TarkovTracker-shaped
 * so the mirror sync (M2.7) is near-identity. One SQLite file per profileKey
 * (`<accountLabel>-<gameMode>`, e.g. `main-regular`) under `data/local/profiles/`.
 *
 * All mutations emit `state.changed`; domain events (raid.*, quest.changed,
 * flea.sale, …) are emitted by the watcher/appliers through `store.events`
 * (CONTRACTS §3).
 */

export type EventSource = "live" | "backfill";

export interface OpenProfileOptions {
  /** directory for the sqlite file (default `<repo>/data/local/profiles`) */
  dir?: string;
  /** in-memory database (tests) */
  memory?: boolean;
}

export interface TaskStateRow {
  taskId: string;
  complete: boolean;
  failed: boolean;
  ts: string | null;
}

export interface ObjectiveStateRow {
  objectiveId: string;
  count: number;
  complete: boolean;
  ts: string | null;
}

export interface TraderStateRow {
  traderId: string;
  level: number;
  rep: number;
  ts: string | null;
}

/** A `connector_reading` insert (CONTRACTS §4). `data` is any JSON-serializable payload. */
export interface ConnectorReadingInput {
  connectorId: string;
  capability: string;
  capturedAt: string;
  gameVersion?: string | null;
  settingsHash?: string | null;
  raidId?: number | null;
  data: unknown;
  /** Provenance: a live connector read vs. a manual capture. */
  source?: "connector" | "manual";
}

/** A `connector_reading` row read back (data re-parsed from JSON). */
export interface ConnectorReadingRow {
  id: number;
  connectorId: string;
  capability: string;
  capturedAt: string;
  gameVersion: string | null;
  settingsHash: string | null;
  raidId: number | null;
  data: unknown;
  source: string;
}

/** Filters for {@link ProfileStore.listConnectorReadings}. */
export interface ConnectorReadingQuery {
  capability?: string;
  /** ISO-8601 lower bound on `captured_at` (inclusive). */
  sinceIso?: string;
  limit?: number;
}

/** The remaining external-API budget persisted for one source (CONTRACTS §4). */
export interface SourceQuotaRow {
  sourceId: string;
  readsRemaining: number | null;
  writesRemaining: number | null;
  resetsAt: string | null;
  updatedAt: string;
}

/** A `source_quota` upsert patch — fields left `undefined` preserve the stored value. */
export interface SourceQuotaPatch {
  readsRemaining?: number;
  writesRemaining?: number;
  resetsAt?: string;
}

export type RaidLifecycle =
  | { event: "raid.started"; payload: EngineEventMap["raid.started"] }
  | { event: "raid.ended"; payload: EngineEventMap["raid.ended"] };

export interface RaidPulseRow {
  id: number;
  sessionKey: string;
  sid: string | null;
  raidId: number | null;
  score: number;
  elapsedSec: number;
  ts: string;
}

/** Structurally satisfies @tac/planner's PlayerState input (planner is not a dependency). */
export interface PlayerStateShape {
  gameMode: GameMode;
  level: number;
  faction?: "USEC" | "BEAR";
  prestige: number;
  completedTasks: string[];
  failedTasks: string[];
  traderRep: Record<string, number>;
}

// ---------------------------------------------------------------------------
// TarkovTracker GET /progress schema (research/02 §1/§3) — tolerant, passthrough.

const TrackerTaskProgress = z
  .object({
    id: z.string(),
    complete: z.boolean().optional(),
    failed: z.boolean().optional(),
    invalid: z.boolean().optional(),
  })
  .passthrough();

const TrackerObjectiveProgress = z
  .object({
    id: z.string(),
    complete: z.boolean().optional(),
    count: z.number().optional(),
    invalid: z.boolean().optional(),
  })
  .passthrough();

const TrackerModuleProgress = z
  .object({ id: z.string(), complete: z.boolean().optional() })
  .passthrough();

export const TarkovTrackerProgress = z
  .object({
    tasksProgress: z.array(TrackerTaskProgress).default([]),
    taskObjectivesProgress: z.array(TrackerObjectiveProgress).default([]),
    hideoutModulesProgress: z.array(TrackerModuleProgress).default([]),
    hideoutPartsProgress: z.array(TrackerObjectiveProgress).default([]),
    playerLevel: z.number().optional(),
    gameEdition: z.union([z.string(), z.number()]).optional(),
    pmcFaction: z.string().optional(),
    displayName: z.string().optional(),
    userId: z.union([z.string(), z.number()]).optional(),
    /**
     * Trader standings — NOT returned by the public `/progress` API today
     * (research/02 §1: hideout modules, traders, skills are read-only / absent),
     * but tolerated "if present" so a future gateway that exposes the Supabase
     * `traders{level,reputation}` blob syncs without a schema change.
     */
    traders: z
      .record(
        z.string(),
        z.object({ level: z.number().optional(), reputation: z.number().optional() }).passthrough(),
      )
      .optional(),
  })
  .passthrough();
export type TarkovTrackerProgress = z.infer<typeof TarkovTrackerProgress>;

/** Per-field counts of what a `/progress` sync actually mutated (unchanged rows are skipped). */
export interface TarkovTrackerApplyCounts {
  tasks: number;
  objectives: number;
  hideout: number;
  traders: number;
  level: boolean;
  faction: boolean;
}

/**
 * Thrown when a progression import targets an unknown session plane.
 */
export class UnsupportedPlaneImportError extends Error {
  constructor(
    readonly profileKey: string,
    readonly plane: SessionMode,
  ) {
    super(`profile ${profileKey} is on the unknown '${plane}' plane — progression import is not supported`);
    this.name = "UnsupportedPlaneImportError";
  }
}

/** Result of {@link ProfileStore.importTarkovTracker} — the parsed payload + a change summary. */
export interface TarkovTrackerImportResult {
  progress: TarkovTrackerProgress;
  applied: TarkovTrackerApplyCounts;
  /** True iff at least one row/field was mutated (drives "emit only when changed"). */
  changed: boolean;
}

/** hideout module ids in the 1.0.6 snapshot are `<stationId>-<level>` */
const MODULE_ID = /^([0-9a-f]{24})-(\d+)$/;

function nowIso(): string {
  return new Date().toISOString();
}

export class ProfileStore {
  readonly events: EngineEmitter;

  constructor(
    readonly profileKey: string,
    readonly db: DatabaseSync,
  ) {
    this.events = new EngineEmitter((event, payload) => {
      this.db
        .prepare("INSERT INTO event_log (event, ts, payload) VALUES (?, ?, ?)")
        .run(event, payload.ts, JSON.stringify(payload));
    });
  }

  close(): void {
    this.db.close();
  }

  latestRaidLifecycle(): RaidLifecycle | null {
    const row = this.db
      .prepare(
        "SELECT event, payload FROM event_log WHERE event IN ('raid.started', 'raid.ended') ORDER BY id DESC LIMIT 1",
      )
      .get() as { event: RaidLifecycle["event"]; payload: string } | undefined;
    if (!row) return null;
    return { event: row.event, payload: JSON.parse(row.payload) } as RaidLifecycle;
  }

  recordRaidPulse(input: {
    sessionKey: string;
    sid: string | null;
    score: number;
    elapsedSec: number;
    ts?: string;
  }): RaidPulseRow {
    const ts = input.ts ?? nowIso();
    const result = this.db
      .prepare(
        `INSERT INTO raid_pulses (session_key, sid, score, elapsed_sec, ts)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(input.sessionKey, input.sid, input.score, input.elapsedSec, ts);
    return this.getRaidPulse(Number(result.lastInsertRowid))!;
  }

  getRaidPulse(id: number): RaidPulseRow | null {
    const row = this.db
      .prepare("SELECT id, session_key, sid, raid_id, score, elapsed_sec, ts FROM raid_pulses WHERE id = ?")
      .get(id) as {
        id: number; session_key: string; sid: string | null; raid_id: number | null;
        score: number; elapsed_sec: number; ts: string;
      } | undefined;
    return row ? {
      id: row.id,
      sessionKey: row.session_key,
      sid: row.sid,
      raidId: row.raid_id,
      score: row.score,
      elapsedSec: row.elapsed_sec,
      ts: row.ts,
    } : null;
  }

  listRaidPulses(sessionKey: string): RaidPulseRow[] {
    const rows = this.db
      .prepare("SELECT id FROM raid_pulses WHERE session_key = ? ORDER BY ts, id")
      .all(sessionKey) as { id: number }[];
    return rows.map((row) => this.getRaidPulse(row.id)!);
  }

  // -- meta -----------------------------------------------------------------

  getMeta(key: string): string | null {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? null;
  }

  setMeta(key: string, value: string | null, reason = `meta.${key}`): void {
    if (value === null) this.db.prepare("DELETE FROM meta WHERE key = ?").run(key);
    else
      this.db
        .prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run(key, value);
    this.changed(reason);
  }

  /**
   * Write `value` only when it differs from what's stored (so a no-op sync emits
   * no `state.changed`). Returns whether it actually wrote.
   */
  private setMetaIfChanged(key: string, value: string, reason = `meta.${key}`): boolean {
    if (this.getMeta(key) === value) return false;
    this.setMeta(key, value, reason);
    return true;
  }

  private metaNumber(key: string, fallback: number): number {
    const raw = this.getMeta(key);
    const n = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(n) ? n : fallback;
  }

  private metaJson<T>(key: string): T | null {
    const raw = this.getMeta(key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  /**
   * The session plane this profile ingests (CONTRACTS §1.1): `regular`/`pve`
   * and `pvp-season` are isolated planning planes.
   * Log windows on any OTHER plane are quarantined by the watcher/backfill.
   */
  get sessionPlane(): SessionMode {
    const parsed = SessionMode.safeParse(this.getMeta("gameMode"));
    if (parsed.success) return parsed.data;
    return planeForProfileKey(this.profileKey);
  }

  /** World-data mode. Unknown planes remain parked; `regular` is only a display fallback. */
  get gameMode(): GameMode {
    const plane = this.sessionPlane;
    return isGameMode(plane) ? plane : "regular";
  }

  get level(): number {
    return this.metaNumber("level", 1);
  }
  setLevel(level: number): void {
    this.setMeta("level", String(level), "level");
  }

  get xpOffset(): number {
    return this.metaNumber("xpOffset", 0);
  }
  setXpOffset(xp: number): void {
    this.setMeta("xpOffset", String(xp), "xpOffset");
  }

  get prestige(): number {
    return this.metaNumber("prestige", 0);
  }
  setPrestige(p: number): void {
    this.setMeta("prestige", String(p), "prestige");
  }

  get faction(): "USEC" | "BEAR" | null {
    const raw = this.getMeta("faction");
    return raw === "USEC" || raw === "BEAR" ? raw : null;
  }
  setFaction(f: "USEC" | "BEAR"): void {
    this.setMeta("faction", f, "faction");
  }

  get progressEpoch(): number {
    return this.metaNumber("progressEpoch", 0);
  }
  bumpProgressEpoch(): number {
    const next = this.progressEpoch + 1;
    this.setMeta("progressEpoch", String(next), "progressEpoch");
    return next;
  }

  get profileId(): string | null {
    return this.getMeta("profileId");
  }

  getGoals<T = unknown>(): T | null {
    return this.metaJson<T>("goals");
  }
  setGoals(goals: unknown): void {
    this.setMeta("goals", JSON.stringify(goals), "goals");
  }

  getWeights<T = unknown>(): T | null {
    return this.metaJson<T>("weights");
  }
  setWeights(weights: unknown): void {
    this.setMeta("weights", JSON.stringify(weights), "weights");
  }

  getPreparation<T = unknown>(): T | null {
    return this.metaJson<T>("preparation");
  }
  setPreparation(preparation: unknown): void {
    // Preparation affects only the on-demand Quartermaster projection, not the
    // task plan, so avoid a redundant state.changed -> planner rebuild.
    this.db
      .prepare("INSERT INTO meta (key, value) VALUES ('preparation', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(JSON.stringify(preparation));
  }

  getStoryProgress<T = unknown>(): T | null {
    return this.metaJson<T>("storyProgress");
  }

  setStoryProgress(progress: unknown, reason = "manual-update"): void {
    const next = JSON.stringify(progress);
    const current = this.getMeta("storyProgress");
    if (current === next) return;
    const snapshot = current ?? JSON.stringify({ stages: {}, decisions: {} });
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare(
        "INSERT INTO story_progress_history (ts, reason, progress) VALUES (?, ?, ?)",
      ).run(nowIso(), reason, snapshot);
      this.db.prepare(
        "INSERT INTO meta (key, value) VALUES ('storyProgress', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ).run(next);
      this.db.prepare(
        `DELETE FROM story_progress_history WHERE id NOT IN (
          SELECT id FROM story_progress_history ORDER BY id DESC LIMIT 200
        )`,
      ).run();
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    this.changed("story");
  }

  listStoryProgressHistory<T = unknown>(limit = 20): Array<{ id: number; ts: string; reason: string; progress: T }> {
    const safeLimit = Math.max(1, Math.min(200, Math.trunc(limit)));
    const rows = this.db.prepare(
      "SELECT id, ts, reason, progress FROM story_progress_history ORDER BY id DESC LIMIT ?",
    ).all(safeLimit) as Array<{ id: number; ts: string; reason: string; progress: string }>;
    return rows.map((row) => ({ ...row, progress: JSON.parse(row.progress) as T }));
  }

  getLogCursor<T = unknown>(): T | null {
    return this.metaJson<T>("lastLogCursor");
  }
  setLogCursor(cursor: unknown): void {
    // cursor updates are bookkeeping, not player-state changes — no event
    this.db
      .prepare("INSERT INTO meta (key, value) VALUES ('lastLogCursor', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(JSON.stringify(cursor));
  }

  // -- tasks ----------------------------------------------------------------

  getTask(taskId: string): TaskStateRow | null {
    const row = this.db
      .prepare("SELECT task_id, complete, failed, ts FROM task_state WHERE task_id = ?")
      .get(taskId) as { task_id: string; complete: number; failed: number; ts: string | null } | undefined;
    return row ? { taskId: row.task_id, complete: !!row.complete, failed: !!row.failed, ts: row.ts } : null;
  }

  getTasks(): TaskStateRow[] {
    const rows = this.db.prepare("SELECT task_id, complete, failed, ts FROM task_state").all() as {
      task_id: string;
      complete: number;
      failed: number;
      ts: string | null;
    }[];
    return rows.map((r) => ({ taskId: r.task_id, complete: !!r.complete, failed: !!r.failed, ts: r.ts }));
  }

  /** Task starts observed directly in EFT logs, excluding no longer-active tasks. */
  getStartedTaskIds(): string[] {
    return (this.db
      .prepare(
        `SELECT DISTINCT q.task_id AS taskId
         FROM quest_events q
         LEFT JOIN task_state s ON s.task_id = q.task_id
         WHERE q.status = 'started' AND COALESCE(s.complete, 0) = 0 AND COALESCE(s.failed, 0) = 0
         ORDER BY q.task_id`,
      )
      .all() as { taskId: string }[]).map((row) => row.taskId);
  }

  setTaskState(
    taskId: string,
    state: { complete?: boolean; failed?: boolean; ts?: string | null },
    reason = "task",
  ): void {
    const existing = this.getTask(taskId);
    const complete = state.complete ?? existing?.complete ?? false;
    const failed = state.failed ?? existing?.failed ?? false;
    const ts = state.ts !== undefined ? state.ts : (existing?.ts ?? nowIso());
    this.db
      .prepare(
        `INSERT INTO task_state (task_id, complete, failed, ts) VALUES (?, ?, ?, ?)
         ON CONFLICT(task_id) DO UPDATE SET complete = excluded.complete, failed = excluded.failed, ts = excluded.ts`,
      )
      .run(taskId, complete ? 1 : 0, failed ? 1 : 0, ts);
    this.changed(reason);
  }

  // -- objectives -----------------------------------------------------------

  setObjectiveState(
    objectiveId: string,
    state: { count?: number; complete?: boolean; ts?: string | null },
    reason = "objective",
  ): void {
    const existing = this.db
      .prepare("SELECT count, complete FROM objective_state WHERE objective_id = ?")
      .get(objectiveId) as { count: number; complete: number } | undefined;
    const count = state.count ?? existing?.count ?? 0;
    const complete = state.complete ?? !!existing?.complete;
    const ts = state.ts !== undefined ? state.ts : nowIso();
    this.db
      .prepare(
        `INSERT INTO objective_state (objective_id, count, complete, ts) VALUES (?, ?, ?, ?)
         ON CONFLICT(objective_id) DO UPDATE SET count = excluded.count, complete = excluded.complete, ts = excluded.ts`,
      )
      .run(objectiveId, count, complete ? 1 : 0, ts);
    this.changed(reason);
  }

  getObjectives(): ObjectiveStateRow[] {
    const rows = this.db
      .prepare("SELECT objective_id, count, complete, ts FROM objective_state")
      .all() as { objective_id: string; count: number; complete: number; ts: string | null }[];
    return rows.map((r) => ({ objectiveId: r.objective_id, count: r.count, complete: !!r.complete, ts: r.ts }));
  }

  // -- hideout / traders ------------------------------------------------------

  setHideoutLevel(stationId: string, level: number, ts: string | null = null): void {
    this.db
      .prepare(
        `INSERT INTO hideout_state (station_id, level, ts) VALUES (?, ?, ?)
         ON CONFLICT(station_id) DO UPDATE SET level = excluded.level, ts = excluded.ts`,
      )
      .run(stationId, level, ts ?? nowIso());
    this.changed("hideout");
  }

  getHideout(): { stationId: string; level: number; ts: string | null }[] {
    const rows = this.db.prepare("SELECT station_id, level, ts FROM hideout_state").all() as {
      station_id: string;
      level: number;
      ts: string | null;
    }[];
    return rows.map((r) => ({ stationId: r.station_id, level: r.level, ts: r.ts }));
  }

  setTraderState(traderId: string, state: { level?: number; rep?: number }, ts: string | null = null): void {
    const existing = this.db
      .prepare("SELECT level, rep FROM trader_state WHERE trader_id = ?")
      .get(traderId) as { level: number; rep: number } | undefined;
    const level = state.level ?? existing?.level ?? 1;
    const rep = state.rep ?? existing?.rep ?? 0;
    this.db
      .prepare(
        `INSERT INTO trader_state (trader_id, level, rep, ts) VALUES (?, ?, ?, ?)
         ON CONFLICT(trader_id) DO UPDATE SET level = excluded.level, rep = excluded.rep, ts = excluded.ts`,
      )
      .run(traderId, level, rep, ts ?? nowIso());
    this.changed("trader");
  }

  getTraders(): TraderStateRow[] {
    const rows = this.db.prepare("SELECT trader_id, level, rep, ts FROM trader_state").all() as {
      trader_id: string;
      level: number;
      rep: number;
      ts: string | null;
    }[];
    return rows.map((r) => ({ traderId: r.trader_id, level: r.level, rep: r.rep, ts: r.ts }));
  }

  // -- event application (watcher / backfill) --------------------------------

  /**
   * Apply a quest transition (log types 10/11/12). Idempotent: an identical
   * (task, status, ts, source) event is ignored, so backfill re-runs are safe.
   * Returns true when the event was new.
   */
  applyQuestEvent(
    ev: { taskId: string; status: "started" | "completed" | "failed"; ts: string },
    source: EventSource = "live",
    emit = true,
  ): boolean {
    const dupe = this.db
      .prepare("SELECT 1 FROM quest_events WHERE task_id = ? AND status = ? AND ts = ?")
      .get(ev.taskId, ev.status, ev.ts);
    if (dupe) return false;
    this.db
      .prepare("INSERT INTO quest_events (task_id, status, ts, source) VALUES (?, ?, ?, ?)")
      .run(ev.taskId, ev.status, ev.ts, source);

    if (ev.status === "completed") this.setTaskState(ev.taskId, { complete: true, failed: false, ts: ev.ts }, "quest");
    else if (ev.status === "failed") this.setTaskState(ev.taskId, { complete: false, failed: true, ts: ev.ts }, "quest");
    else if (!this.getTask(ev.taskId)) this.setTaskState(ev.taskId, { complete: false, failed: false, ts: ev.ts }, "quest");
    else this.changed("quest");

    if (emit) this.events.emit("quest.changed", { taskId: ev.taskId, status: ev.status, ts: ev.ts });
    return true;
  }

  /**
   * Journal a finished raid (M2.8). Dedupes on sid (or map+started_at when the
   * sid never arrived) so live-tail + backfill never double-write.
   * Returns the row id, or null when it was already journaled.
   */
  recordRaid(draft: RaidDraft, source: EventSource = "live", version: string | null = null): number | null {
    // Defense in depth: only this profile's own session plane may be
    // journaled here. Callers window by mode already; this backstop keeps the
    // invariant local to the store (CONTRACTS §1.1).
    if (draft.mode !== this.sessionPlane) return null;
    const dupe = draft.sid
      ? (this.db
          .prepare("SELECT id, started_at, ended_at, duration_sec FROM raids WHERE sid = ?")
          .get(draft.sid) as
          | { id: number; started_at: string | null; ended_at: string | null; duration_sec: number | null }
          | undefined)
      : this.db
          .prepare("SELECT id, started_at, ended_at, duration_sec FROM raids WHERE sid IS NULL AND map IS ? AND started_at IS ?")
          .get(draft.map, draft.startedAt) as
          | { id: number; started_at: string | null; ended_at: string | null; duration_sec: number | null }
          | undefined;
    if (dupe) {
      const existingInvalid =
        dupe.duration_sec === null ||
        dupe.duration_sec < 0 ||
        dupe.ended_at === null ||
        (dupe.started_at !== null && dupe.ended_at < dupe.started_at);
      const incomingValid =
        draft.startedAt !== null &&
        draft.endedAt !== null &&
        draft.endedAt >= draft.startedAt &&
        draft.durationSec !== null &&
        draft.durationSec >= 0;
      if (!existingInvalid || !incomingValid) return null;

      this.db
        .prepare(
          `UPDATE raids SET map = ?, mode = ?, queued_at = ?, started_at = ?, ended_at = ?,
           queue_sec = ?, duration_sec = ?, outcome = ?, source = ?, version = ? WHERE id = ?`,
        )
        .run(
          draft.map,
          draft.mode,
          draft.queuedAt,
          draft.startedAt,
          draft.endedAt,
          draft.queueSec,
          draft.durationSec,
          draft.outcome,
          source,
          version,
          dupe.id,
        );
      this.changed("raid");
      this.linkRaidPulses(dupe.id, draft.sid, draft.startedAt);
      return dupe.id;
    }
    const res = this.db
      .prepare(
        `INSERT INTO raids (sid, map, mode, queued_at, started_at, ended_at, queue_sec, duration_sec, outcome, source, version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        draft.sid,
        draft.map,
        draft.mode,
        draft.queuedAt,
        draft.startedAt,
        draft.endedAt,
        draft.queueSec,
        draft.durationSec,
        draft.outcome,
        source,
        version,
      );
    const raidId = Number(res.lastInsertRowid);
    this.linkRaidPulses(raidId, draft.sid, draft.startedAt);
    this.changed("raid");
    return raidId;
  }

  private linkRaidPulses(raidId: number, sid: string | null, startedAt: string | null): void {
    if (sid) {
      this.db.prepare("UPDATE raid_pulses SET raid_id = ? WHERE raid_id IS NULL AND sid = ?").run(raidId, sid);
    } else if (startedAt) {
      this.db
        .prepare("UPDATE raid_pulses SET raid_id = ? WHERE raid_id IS NULL AND session_key = ?")
        .run(raidId, `start:${startedAt}`);
    }
  }

  /** Record a flea sale (log ChatMessageReceived type 4). Idempotent on (item, amount, ts). */
  recordFleaSale(ev: { itemId: string; amount: number; ts: string }, emit = true): boolean {
    const dupe = this.db
      .prepare("SELECT 1 FROM flea_sales WHERE item_name = ? AND amount = ? AND ts = ?")
      .get(ev.itemId, ev.amount, ev.ts);
    if (dupe) return false;
    this.db
      .prepare("INSERT INTO flea_sales (item_name, amount, ts) VALUES (?, ?, ?)")
      .run(ev.itemId, ev.amount, ev.ts);
    this.changed("flea");
    if (emit) this.events.emit("flea.sale", { itemName: ev.itemId, amount: ev.amount, ts: ev.ts });
    return true;
  }

  recordPosition(pos: { map: string | null; x: number; y: number; z: number; filename: string; ts: string }): void {
    this.db
      .prepare("INSERT INTO positions (raid_id, map, x, y, z, filename, ts) VALUES (NULL, ?, ?, ?, ?, ?, ?)")
      .run(pos.map, pos.x, pos.y, pos.z, pos.filename, pos.ts);
    this.changed("position");
    this.events.emit("position", pos);
  }

  // -- TarkovTracker import/export (M2.1 / M2.7) ------------------------------

  /**
   * Apply a TarkovTracker `GET /progress` payload to the store (either the bare
   * progress object or the `{ data: ... }` wrapper). This is the SINGLE mapper —
   * the M2.7 one-shot seed, the on-demand sync route, and the scheduled read
   * feed (SPEC-8) all funnel through here so field coverage never forks.
   *
   * Change-aware: every field is compared to what's stored and a setter fires
   * ONLY on a real difference, so a no-op sync mutates nothing and emits no
   * `state.changed`. Returns per-field counts of what was applied.
   *
   * Field coverage: tasksProgress → task_state, taskObjectivesProgress (with
   * counts) → objective_state, hideoutModulesProgress → hideout_state (station =
   * max completed level), playerLevel → level, pmcFaction → faction, and
   * `traders` (level/rep) if the payload ever carries them. Lossless: fields the
   * local schema has no table for (raw module list, hideout parts, edition,
   * display name) are kept in meta so `exportTarkovTracker()` round-trips.
   */
  importTarkovTracker(progressJson: unknown): TarkovTrackerImportResult {
    // Unknown/future modes fail closed. Known planes are protected by the
    // mode-specific token check in the service before this mapper is reached.
    if (this.sessionPlane === "unknown") {
      throw new UnsupportedPlaneImportError(this.profileKey, this.sessionPlane);
    }
    const wrapped = progressJson as { data?: unknown } | null;
    const body = wrapped && typeof wrapped === "object" && "data" in wrapped ? wrapped.data : progressJson;
    const progress = TarkovTrackerProgress.parse(body);

    const applied: TarkovTrackerApplyCounts = {
      tasks: 0,
      objectives: 0,
      hideout: 0,
      traders: 0,
      level: false,
      faction: false,
    };

    for (const t of progress.tasksProgress) {
      if (t.invalid) continue;
      const complete = t.complete ?? false;
      const failed = t.failed ?? false;
      const existing = this.getTask(t.id);
      if (existing && existing.complete === complete && existing.failed === failed) continue;
      this.setTaskState(t.id, { complete, failed, ts: null }, "import");
      applied.tasks++;
    }

    for (const o of progress.taskObjectivesProgress) {
      if (o.invalid) continue;
      const count = o.count ?? 0;
      const complete = o.complete ?? false;
      const existing = this.db
        .prepare("SELECT count, complete FROM objective_state WHERE objective_id = ?")
        .get(o.id) as { count: number; complete: number } | undefined;
      if (existing && existing.count === count && !!existing.complete === complete) continue;
      this.setObjectiveState(o.id, { count, complete, ts: null }, "import");
      applied.objectives++;
    }

    // hideout module ids are `<stationId>-<level>` in current tarkov.dev data
    const stationLevels = new Map<string, number>();
    for (const m of progress.hideoutModulesProgress) {
      if (!m.complete) continue;
      const match = MODULE_ID.exec(m.id);
      if (!match) continue;
      const [, stationId, levelRaw] = match;
      const level = Number(levelRaw);
      if (stationId && level > (stationLevels.get(stationId) ?? 0)) stationLevels.set(stationId, level);
    }
    const existingHideout = new Map(this.getHideout().map((h) => [h.stationId, h.level]));
    for (const [stationId, level] of stationLevels) {
      if (existingHideout.get(stationId) === level) continue;
      this.setHideoutLevel(stationId, level, null);
      applied.hideout++;
    }

    // traders (if the payload carries them — see the schema note; normally absent)
    if (progress.traders) {
      const existingTraders = new Map(this.getTraders().map((t) => [t.traderId, t]));
      for (const [traderId, t] of Object.entries(progress.traders)) {
        const existing = existingTraders.get(traderId);
        const levelDiffers = t.level !== undefined && t.level !== existing?.level;
        const repDiffers = t.reputation !== undefined && t.reputation !== existing?.rep;
        if (!levelDiffers && !repDiffers) continue;
        this.setTraderState(traderId, {
          ...(t.level !== undefined ? { level: t.level } : {}),
          ...(t.reputation !== undefined ? { rep: t.reputation } : {}),
        });
        applied.traders++;
      }
    }

    if (progress.playerLevel !== undefined && progress.playerLevel !== this.level) {
      this.setLevel(progress.playerLevel);
      applied.level = true;
    }
    if ((progress.pmcFaction === "USEC" || progress.pmcFaction === "BEAR") && progress.pmcFaction !== this.faction) {
      this.setFaction(progress.pmcFaction);
      applied.faction = true;
    }

    let metaChanged = this.setMetaIfChanged("trackerHideoutModules", JSON.stringify(progress.hideoutModulesProgress), "import");
    metaChanged = this.setMetaIfChanged("trackerHideoutParts", JSON.stringify(progress.hideoutPartsProgress), "import") || metaChanged;
    const validTasks = progress.tasksProgress.filter((task) => !task.invalid);
    metaChanged = this.setMetaIfChanged(
      "trackerInvalidTasks",
      JSON.stringify(progress.tasksProgress.filter((task) => task.invalid).map((task) => task.id).sort()),
      "import",
    ) || metaChanged;
    metaChanged = this.setMetaIfChanged("trackerTaskSummary", JSON.stringify({
      total: validTasks.length,
      completed: validTasks.filter((task) => task.complete).length,
    }), "import") || metaChanged;
    if (progress.gameEdition !== undefined)
      metaChanged = this.setMetaIfChanged("gameEdition", String(progress.gameEdition), "import") || metaChanged;
    if (progress.displayName !== undefined)
      metaChanged = this.setMetaIfChanged("displayName", progress.displayName, "import") || metaChanged;

    const changed =
      applied.tasks + applied.objectives + applied.hideout + applied.traders > 0 ||
      applied.level ||
      applied.faction ||
      metaChanged;
    if (changed) this.changed("tarkovtracker.import");
    return { progress, applied, changed };
  }

  /** Rebuild a TarkovTracker-progress-shaped object from local state (round-trip counterpart). */
  exportTarkovTracker(): TarkovTrackerProgress {
    const out: TarkovTrackerProgress = {
      tasksProgress: this.getTasks()
        .map((t) => ({ id: t.taskId, complete: t.complete, failed: t.failed }))
        .sort((a, b) => a.id.localeCompare(b.id)),
      taskObjectivesProgress: this.getObjectives()
        .map((o) => ({ id: o.objectiveId, complete: o.complete, count: o.count }))
        .sort((a, b) => a.id.localeCompare(b.id)),
      hideoutModulesProgress: this.metaJson<{ id: string; complete?: boolean }[]>("trackerHideoutModules") ?? [],
      hideoutPartsProgress: this.metaJson<{ id: string; complete?: boolean; count?: number }[]>("trackerHideoutParts") ?? [],
      playerLevel: this.level,
    };
    const faction = this.faction;
    if (faction) out.pmcFaction = faction;
    const edition = this.getMeta("gameEdition");
    if (edition !== null) out.gameEdition = edition;
    const displayName = this.getMeta("displayName");
    if (displayName !== null) out.displayName = displayName;
    return out;
  }

  // -- progression snapshots --------------------------------------------------

  /**
   * Persist the current progression projection before an import mutates it.
   * Upstream corruption is not always detectable by content (a seasonal write
   * landing on a PvP row reuses the same task ids), so a restorable "before"
   * state plus the receipt that justified the apply is the only recourse once a
   * bad sync is discovered after the fact. Returns the snapshot row id.
   */
  snapshotProgress(reason: string, receipt?: unknown): number {
    const info = this.db
      .prepare("INSERT INTO progress_snapshot (ts, reason, progress, receipt) VALUES (?, ?, ?, ?)")
      .run(
        nowIso(),
        reason,
        JSON.stringify(this.exportTarkovTracker()),
        receipt === undefined ? null : JSON.stringify(receipt),
      );
    return Number(info.lastInsertRowid as number | bigint);
  }

  /** Most recent progression snapshots, newest first (id/ts/reason only — payloads stay on disk). */
  listProgressSnapshots(limit = 10): { id: number; ts: string; reason: string }[] {
    return this.db
      .prepare("SELECT id, ts, reason FROM progress_snapshot ORDER BY id DESC LIMIT ?")
      .all(limit) as { id: number; ts: string; reason: string }[];
  }

  /** Read one snapshot's stored projection back (for inspection or restore). */
  getProgressSnapshot(id: number): { id: number; ts: string; reason: string; progress: TarkovTrackerProgress } | null {
    const row = this.db.prepare("SELECT id, ts, reason, progress FROM progress_snapshot WHERE id = ?").get(id) as
      | { id: number; ts: string; reason: string; progress: string }
      | undefined;
    if (!row) return null;
    return { id: row.id, ts: row.ts, reason: row.reason, progress: JSON.parse(row.progress) as TarkovTrackerProgress };
  }

  /** Trim snapshot history to the newest `keep` rows. */
  pruneProgressSnapshots(keep = 20): number {
    const info = this.db
      .prepare("DELETE FROM progress_snapshot WHERE id NOT IN (SELECT id FROM progress_snapshot ORDER BY id DESC LIMIT ?)")
      .run(keep);
    return Number(info.changes as number | bigint);
  }

  // -- planner handoff --------------------------------------------------------

  toPlayerState(): PlayerStateShape {
    const tasks = this.getTasks();
    const traderRep: Record<string, number> = {};
    for (const t of this.getTraders()) traderRep[t.traderId] = t.rep;
    const state: PlayerStateShape = {
      gameMode: this.gameMode,
      level: this.level,
      prestige: this.prestige,
      completedTasks: tasks.filter((t) => t.complete).map((t) => t.taskId).sort(),
      failedTasks: tasks.filter((t) => t.failed && !t.complete).map((t) => t.taskId).sort(),
      traderRep,
    };
    const faction = this.faction;
    if (faction) state.faction = faction;
    return state;
  }

  // -- connector readings (M9 provenance store, M10 persistence) --------------

  /**
   * Persist a provenance-tagged connector/manual reading (CONTRACTS §4). `data`
   * is stored as JSON. Returns the row id. Bookkeeping (the service already
   * broadcasts `connector.reading` on the wire), so no `state.changed` emit.
   */
  insertConnectorReading(r: ConnectorReadingInput): number {
    const res = this.db
      .prepare(
        `INSERT INTO connector_reading
           (connector_id, capability, captured_at, game_version, settings_hash, raid_id, data, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        r.connectorId,
        r.capability,
        r.capturedAt,
        r.gameVersion ?? null,
        r.settingsHash ?? null,
        r.raidId ?? null,
        JSON.stringify(r.data ?? null),
        r.source ?? "connector",
      );
    return Number(res.lastInsertRowid);
  }

  /** Read connector readings back, most-recent first, with optional filters. */
  listConnectorReadings(query: ConnectorReadingQuery = {}): ConnectorReadingRow[] {
    const clauses: string[] = [];
    const params: string[] = [];
    if (query.capability !== undefined) {
      clauses.push("capability = ?");
      params.push(query.capability);
    }
    if (query.sinceIso !== undefined) {
      clauses.push("captured_at >= ?");
      params.push(query.sinceIso);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit =
      query.limit !== undefined ? ` LIMIT ${Math.max(0, Math.floor(query.limit))}` : "";
    const rows = this.db
      .prepare(
        `SELECT id, connector_id, capability, captured_at, game_version, settings_hash, raid_id, data, source
         FROM connector_reading ${where} ORDER BY captured_at DESC, id DESC${limit}`,
      )
      .all(...params) as {
      id: number;
      connector_id: string;
      capability: string;
      captured_at: string;
      game_version: string | null;
      settings_hash: string | null;
      raid_id: number | null;
      data: string;
      source: string;
    }[];
    return rows.map((row) => {
      let data: unknown = null;
      try {
        data = JSON.parse(row.data);
      } catch {
        data = row.data;
      }
      return {
        id: row.id,
        connectorId: row.connector_id,
        capability: row.capability,
        capturedAt: row.captured_at,
        gameVersion: row.game_version,
        settingsHash: row.settings_hash,
        raidId: row.raid_id,
        data,
        source: row.source,
      };
    });
  }

  // -- source quota (M10 shared external-API budget, restore-across-restarts) --

  /**
   * Fold a source's remaining budget into the persisted ledger (CONTRACTS §4).
   * Merge semantics: fields absent from `patch` keep their stored value, so a
   * fold that only reports reads never clobbers a known write budget. Pure
   * bookkeeping shared with the user's other tools → no `state.changed` emit.
   */
  upsertSourceQuota(sourceId: string, patch: SourceQuotaPatch): void {
    const existing = this.getSourceQuota(sourceId);
    const readsRemaining =
      patch.readsRemaining !== undefined ? patch.readsRemaining : (existing?.readsRemaining ?? null);
    const writesRemaining =
      patch.writesRemaining !== undefined ? patch.writesRemaining : (existing?.writesRemaining ?? null);
    const resetsAt = patch.resetsAt !== undefined ? patch.resetsAt : (existing?.resetsAt ?? null);
    this.db
      .prepare(
        `INSERT INTO source_quota (source_id, reads_remaining, writes_remaining, resets_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(source_id) DO UPDATE SET
           reads_remaining = excluded.reads_remaining,
           writes_remaining = excluded.writes_remaining,
           resets_at = excluded.resets_at,
           updated_at = excluded.updated_at`,
      )
      .run(sourceId, readsRemaining, writesRemaining, resetsAt, nowIso());
  }

  /** The persisted quota for one source, or `null` if none recorded yet. */
  getSourceQuota(sourceId: string): SourceQuotaRow | null {
    const row = this.db
      .prepare(
        "SELECT source_id, reads_remaining, writes_remaining, resets_at, updated_at FROM source_quota WHERE source_id = ?",
      )
      .get(sourceId) as
      | {
          source_id: string;
          reads_remaining: number | null;
          writes_remaining: number | null;
          resets_at: string | null;
          updated_at: string;
        }
      | undefined;
    return row
      ? {
          sourceId: row.source_id,
          readsRemaining: row.reads_remaining,
          writesRemaining: row.writes_remaining,
          resetsAt: row.resets_at,
          updatedAt: row.updated_at,
        }
      : null;
  }

  /** Every persisted source quota row (for restore-on-startup seeding). */
  getAllSourceQuota(): SourceQuotaRow[] {
    const rows = this.db
      .prepare(
        "SELECT source_id, reads_remaining, writes_remaining, resets_at, updated_at FROM source_quota",
      )
      .all() as {
      source_id: string;
      reads_remaining: number | null;
      writes_remaining: number | null;
      resets_at: string | null;
      updated_at: string;
    }[];
    return rows.map((row) => ({
      sourceId: row.source_id,
      readsRemaining: row.reads_remaining,
      writesRemaining: row.writes_remaining,
      resetsAt: row.resets_at,
      updatedAt: row.updated_at,
    }));
  }

  // -- internals --------------------------------------------------------------

  private changed(reason: string): void {
    this.events.emit("state.changed", { reason, ts: nowIso() });
  }
}

/** Default on-disk location for profile databases (CONTRACTS §2; honours TAC_DATA_DIR). */
export function defaultProfileDir(): string {
  return join(dataLocalDir(), "profiles");
}

/** Session plane encoded in a profile key's suffix (CONTRACTS §2). */
export function planeForProfileKey(profileKey: string): SessionMode {
  if (profileKey.endsWith("-pvp-season")) return "pvp-season";
  return profileKey.endsWith("-pve") ? "pve" : "regular";
}

/**
 * Open (creating if needed) the per-profile store.
 * `profileKey` = `<accountLabel>-<plane>`, e.g. `main-regular`, `main-pve`,
 * `main-pvp-season` (capture-only).
 */
export function openProfile(profileKey: string, opts: OpenProfileOptions = {}): ProfileStore {
  if (!/^[\w.-]+$/.test(profileKey)) throw new Error(`invalid profileKey: ${profileKey}`);
  const location = opts.memory ? ":memory:" : join(opts.dir ?? defaultProfileDir(), `${profileKey}.sqlite`);
  const store = new ProfileStore(profileKey, openDatabase(location));
  if (store.getMeta("gameMode") === null) store.setMeta("gameMode", planeForProfileKey(profileKey), "init");
  return store;
}
