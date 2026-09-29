import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Per-profile SQLite database — CONTRACTS §4. state-engine owns migrations;
 * @tac/insights reads the same file read-only. DDL below is the binding
 * schema contract, verbatim.
 *
 * Driver: node:sqlite (DatabaseSync) — no native deps (CONTRACTS §2).
 */

const DDL = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS task_state (
  task_id TEXT PRIMARY KEY, complete INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0, ts TEXT);
CREATE TABLE IF NOT EXISTS objective_state (
  objective_id TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0,
  complete INTEGER NOT NULL DEFAULT 0, ts TEXT);
CREATE TABLE IF NOT EXISTS hideout_state (station_id TEXT PRIMARY KEY, level INTEGER NOT NULL, ts TEXT);
CREATE TABLE IF NOT EXISTS trader_state (trader_id TEXT PRIMARY KEY, level INTEGER NOT NULL DEFAULT 1, rep REAL NOT NULL DEFAULT 0, ts TEXT);
CREATE TABLE IF NOT EXISTS raids (
  id INTEGER PRIMARY KEY AUTOINCREMENT, sid TEXT, map TEXT, mode TEXT,
  queued_at TEXT, started_at TEXT, ended_at TEXT,
  queue_sec REAL, duration_sec REAL,
  outcome TEXT NOT NULL DEFAULT 'unknown',
  source TEXT NOT NULL DEFAULT 'live',
  version TEXT);
CREATE TABLE IF NOT EXISTS raid_annotations (
  raid_id INTEGER PRIMARY KEY,
  intention TEXT,
  death_cause TEXT,
  loadout_tier TEXT,
  loot_tier TEXT,
  notes TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  objectives_advanced TEXT NOT NULL DEFAULT '[]',
  squad_size INTEGER,
  raid_rating INTEGER,
  raid_xp INTEGER,
  confidence TEXT NOT NULL DEFAULT 'medium',
  updated_at TEXT NOT NULL,
  FOREIGN KEY (raid_id) REFERENCES raids(id));
CREATE TABLE IF NOT EXISTS raid_plan_snapshot (
  raid_id INTEGER PRIMARY KEY,
  plan_hash TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  data TEXT NOT NULL,
  FOREIGN KEY (raid_id) REFERENCES raids(id));
CREATE TABLE IF NOT EXISTS raid_pulses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_key TEXT NOT NULL,
  sid TEXT,
  raid_id INTEGER,
  score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5),
  elapsed_sec INTEGER NOT NULL CHECK(elapsed_sec >= 0),
  ts TEXT NOT NULL,
  FOREIGN KEY (raid_id) REFERENCES raids(id));
CREATE INDEX IF NOT EXISTS idx_raid_pulses_session ON raid_pulses(session_key, ts);
CREATE INDEX IF NOT EXISTS idx_raid_pulses_raid ON raid_pulses(raid_id, ts);
CREATE TABLE IF NOT EXISTS quest_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL,
  status TEXT NOT NULL, ts TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'live');
CREATE TABLE IF NOT EXISTS flea_sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT, item_name TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0, ts TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, raid_id INTEGER, map TEXT,
  x REAL, y REAL, z REAL, filename TEXT, ts TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS calibrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL,
  value REAL NOT NULL, ts TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS perf_samples (
  id INTEGER PRIMARY KEY AUTOINCREMENT, raid_id INTEGER, map TEXT, ts TEXT NOT NULL,
  fps_avg REAL, fps_p1 REAL, frametime_p50 REAL, frametime_p95 REAL, frametime_p99 REAL,
  source TEXT NOT NULL DEFAULT 'presentmon');
-- M9 connectors provenance store; the environment↔outcome join key for M6.3 attribution.
CREATE TABLE IF NOT EXISTS connector_reading (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  connector_id TEXT NOT NULL,
  capability TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  game_version TEXT,
  settings_hash TEXT,
  raid_id INTEGER,
  data TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'connector');
CREATE INDEX IF NOT EXISTS idx_connector_reading_cap ON connector_reading(capability, captured_at);
CREATE INDEX IF NOT EXISTS idx_connector_reading_hash ON connector_reading(settings_hash);
-- M10 sources quota ledger; persists the shared external-API budget across restarts.
CREATE TABLE IF NOT EXISTS source_quota (
  source_id TEXT PRIMARY KEY,
  reads_remaining INTEGER,
  writes_remaining INTEGER,
  resets_at TEXT,
  updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS event_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event TEXT NOT NULL,
  ts TEXT NOT NULL,
  payload TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_event_log_ts ON event_log(ts);
CREATE INDEX IF NOT EXISTS idx_event_log_event_ts ON event_log(event, ts);
-- Pre-import snapshots of the local progression projection. Upstream
-- corruption is not always detectable at read time (a seasonal write landing on
-- a PvP row is indistinguishable by content), so every apply keeps a restorable
-- "before" state and the receipt that justified it.
CREATE TABLE IF NOT EXISTS progress_snapshot (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  reason TEXT NOT NULL,
  progress TEXT NOT NULL,
  receipt TEXT);
CREATE INDEX IF NOT EXISTS idx_progress_snapshot_ts ON progress_snapshot(ts);
CREATE TABLE IF NOT EXISTS story_progress_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  reason TEXT NOT NULL,
  progress TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_story_progress_history_ts ON story_progress_history(ts);
`;

function ensureColumn(db: DatabaseSync, table: string, column: string, ddl: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!columns.some((existing) => existing.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  }
}

/** Repair legacy negative durations from the later valid lifecycle event when available. */
export function repairInvalidRaidDurations(db: DatabaseSync): number {
  const invalid = db
    .prepare("SELECT id, sid, started_at FROM raids WHERE duration_sec < 0")
    .all() as { id: number; sid: string | null; started_at: string | null }[];
  let repaired = 0;

  for (const raid of invalid) {
    const event = raid.sid
      ? (db
          .prepare(
            `SELECT ts, payload FROM event_log
             WHERE event = 'raid.ended'
               AND json_extract(payload, '$.sid') = ?
               AND CAST(json_extract(payload, '$.durationSec') AS REAL) >= 0
               AND (? IS NULL OR ts >= ?)
             ORDER BY ts DESC LIMIT 1`,
          )
          .get(raid.sid, raid.started_at, raid.started_at) as { ts: string; payload: string } | undefined)
      : undefined;

    if (event) {
      const payload = JSON.parse(event.payload) as { durationSec?: unknown };
      const duration = Number(payload.durationSec);
      if (Number.isFinite(duration) && duration >= 0) {
        db.prepare("UPDATE raids SET ended_at = ?, duration_sec = ? WHERE id = ?").run(event.ts, duration, raid.id);
        repaired++;
        continue;
      }
    }

    // Unknown is honest; a negative duration is misleading evidence.
    db.prepare("UPDATE raids SET ended_at = NULL, duration_sec = NULL WHERE id = ?").run(raid.id);
  }

  return repaired;
}

/**
 * Open (creating parent directories as needed) and migrate a profile database.
 * Pass ":memory:" for an in-memory database (tests).
 */
export function openDatabase(location: string): DatabaseSync {
  if (location !== ":memory:") mkdirSync(dirname(location), { recursive: true });
  const db = new DatabaseSync(location);
  if (location !== ":memory:") db.exec("PRAGMA journal_mode = WAL;");
  db.exec(DDL);
  ensureColumn(db, "raid_annotations", "objectives_advanced", "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, "raid_annotations", "squad_size", "INTEGER");
  ensureColumn(db, "raid_annotations", "raid_rating", "INTEGER");
  ensureColumn(db, "raid_annotations", "raid_xp", "INTEGER");
  repairInvalidRaidDurations(db);
  return db;
}
