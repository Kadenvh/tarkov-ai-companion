import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ExperimentSetup, type TelemetryBatch, type TelemetryRecord, type ExperimentSetup as ExperimentSetupType } from "@tac/shared";

const DDL = `
CREATE TABLE IF NOT EXISTS telemetry_hosts (
  host_id TEXT PRIMARY KEY, role TEXT NOT NULL, display_name TEXT NOT NULL,
  certificate_thumbprint TEXT, last_seen_utc_ns TEXT);
CREATE TABLE IF NOT EXISTS telemetry_experiment_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS telemetry_boots (
  boot_id TEXT PRIMARY KEY, host_id TEXT NOT NULL, started_utc_ns TEXT,
  qpc_frequency INTEGER NOT NULL, agent_version TEXT, config_hash TEXT,
  FOREIGN KEY (host_id) REFERENCES telemetry_hosts(host_id));
CREATE TABLE IF NOT EXISTS telemetry_record_identity (
  host_id TEXT NOT NULL, boot_id TEXT NOT NULL, sequence INTEGER NOT NULL,
  kind TEXT NOT NULL, payload_hash TEXT NOT NULL,
  PRIMARY KEY (host_id, boot_id, sequence));
CREATE TABLE IF NOT EXISTS telemetry_metric_1s (
  host_id TEXT NOT NULL, boot_id TEXT NOT NULL, sequence INTEGER NOT NULL,
  raid_id TEXT, phase TEXT, utc_ns TEXT NOT NULL, qpc_ticks TEXT NOT NULL,
  qpc_frequency INTEGER NOT NULL, window_start_qpc TEXT NOT NULL,
  window_end_qpc TEXT NOT NULL, time_epoch INTEGER NOT NULL,
  cpu_pct REAL, process_cpu_pct REAL, mem_used_mib REAL, process_rss_mib REAL,
  gpu_pct REAL, vram_used_mib REAL, disk_read_bps REAL, disk_write_bps REAL,
  nic_rx_bps REAL, nic_tx_bps REAL, quality_flags TEXT NOT NULL, data_json TEXT NOT NULL,
  PRIMARY KEY (host_id, boot_id, sequence));
CREATE TABLE IF NOT EXISTS telemetry_frame_1s (
  host_id TEXT NOT NULL, boot_id TEXT NOT NULL, sequence INTEGER NOT NULL,
  raid_id TEXT, phase TEXT, utc_ns TEXT NOT NULL, qpc_ticks TEXT NOT NULL,
  qpc_frequency INTEGER NOT NULL, window_start_qpc TEXT NOT NULL,
  window_end_qpc TEXT NOT NULL, time_epoch INTEGER NOT NULL,
  frame_count INTEGER, mean_ms REAL, p50_ms REAL, p95_ms REAL, p99_ms REAL,
  p999_ms REAL, max_ms REAL, hitch_33ms_count INTEGER, hitch_50ms_count INTEGER,
  hitch_100ms_count INTEGER, dropped_count INTEGER, present_mode TEXT, frame_type TEXT,
  quality_flags TEXT NOT NULL, data_json TEXT NOT NULL,
  PRIMARY KEY (host_id, boot_id, sequence));
CREATE TABLE IF NOT EXISTS telemetry_probe_samples (
  host_id TEXT NOT NULL, boot_id TEXT NOT NULL, sequence INTEGER NOT NULL,
  raid_id TEXT, utc_ns TEXT NOT NULL, qpc_ticks TEXT NOT NULL, qpc_frequency INTEGER NOT NULL,
  window_start_qpc TEXT NOT NULL, window_end_qpc TEXT NOT NULL, time_epoch INTEGER NOT NULL,
  target_kind TEXT, target_id TEXT, rtt_ms REAL, success INTEGER, timeout_ms REAL,
  route_scope TEXT, quality_flags TEXT NOT NULL, data_json TEXT NOT NULL,
  PRIMARY KEY (host_id, boot_id, sequence));
CREATE TABLE IF NOT EXISTS telemetry_events (
  host_id TEXT NOT NULL, boot_id TEXT NOT NULL, sequence INTEGER NOT NULL,
  raid_id TEXT, utc_ns TEXT NOT NULL, qpc_ticks TEXT NOT NULL, qpc_frequency INTEGER NOT NULL,
  window_start_qpc TEXT NOT NULL, window_end_qpc TEXT NOT NULL, time_epoch INTEGER NOT NULL,
  event_type TEXT, severity TEXT, quality_flags TEXT NOT NULL, payload_json TEXT NOT NULL,
  PRIMARY KEY (host_id, boot_id, sequence));
CREATE TABLE IF NOT EXISTS telemetry_agent_health (
  host_id TEXT NOT NULL, boot_id TEXT NOT NULL, sequence INTEGER NOT NULL,
  utc_ns TEXT NOT NULL, qpc_ticks TEXT NOT NULL, qpc_frequency INTEGER NOT NULL,
  window_start_qpc TEXT NOT NULL, window_end_qpc TEXT NOT NULL, time_epoch INTEGER NOT NULL,
  cpu_pct REAL, ram_mib REAL, disk_write_bps REAL, network_bps REAL,
  queue_depth INTEGER, dropped_records INTEGER, ingest_delay_ms REAL,
  quality_flags TEXT NOT NULL, data_json TEXT NOT NULL,
  PRIMARY KEY (host_id, boot_id, sequence));
CREATE TABLE IF NOT EXISTS telemetry_ingest_batches (
  host_id TEXT NOT NULL, boot_id TEXT NOT NULL, seq_start INTEGER NOT NULL,
  seq_end INTEGER NOT NULL, received_utc_ns TEXT NOT NULL, payload_hash TEXT NOT NULL,
  PRIMARY KEY (host_id, boot_id, seq_start, seq_end));
CREATE TABLE IF NOT EXISTS telemetry_clock_exchanges (
  id INTEGER PRIMARY KEY AUTOINCREMENT, host_id TEXT NOT NULL, boot_id TEXT NOT NULL,
  t0_utc_ns TEXT NOT NULL, t1_utc_ns TEXT NOT NULL, t2_utc_ns TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS telemetry_config_snapshots (
  config_hash TEXT PRIMARY KEY, host_id TEXT NOT NULL, collected_utc_ns TEXT NOT NULL,
  snapshot_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS telemetry_experiments (
  experiment_id TEXT PRIMARY KEY, hypothesis TEXT NOT NULL, primary_metric TEXT NOT NULL,
  start_utc_ns TEXT, end_utc_ns TEXT, status TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS telemetry_conditions (
  condition_id TEXT PRIMARY KEY, route_mode TEXT NOT NULL, optimizer_version TEXT,
  optimizer_node_mode TEXT, region_set TEXT, zoe_mode TEXT, config_hash TEXT,
  condition_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS telemetry_game_runs (
  run_id TEXT PRIMARY KEY, host_id TEXT NOT NULL, boot_id TEXT NOT NULL, pid INTEGER,
  process_start_utc_ns TEXT, process_end_utc_ns TEXT, game_build TEXT, end_reason TEXT,
  data_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS telemetry_raids (
  raid_id TEXT PRIMARY KEY, run_id TEXT, start_utc_ns TEXT, end_utc_ns TEXT,
  map TEXT, game_mode TEXT, server_host_id TEXT, endpoint_id TEXT, experiment_id TEXT,
  intended_condition_id TEXT, observed_condition_id TEXT, status TEXT,
  quality_flags TEXT NOT NULL, data_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS telemetry_eft_segments (
  host_id TEXT NOT NULL, boot_id TEXT NOT NULL, sequence INTEGER NOT NULL, raid_id TEXT,
  server_host_id TEXT, endpoint_id TEXT, address_family TEXT, port_present INTEGER,
  rtt_raw_ms REAL, lose_raw REAL, sent_raw REAL, received_raw REAL,
  is_primary_segment INTEGER, parser_version TEXT, evidence_line_hash TEXT,
  quality_flags TEXT NOT NULL, data_json TEXT NOT NULL,
  PRIMARY KEY (host_id, boot_id, sequence));
CREATE INDEX IF NOT EXISTS idx_telemetry_batches_received ON telemetry_ingest_batches(received_utc_ns);
`;

const text = (record: TelemetryRecord, key: string): string | null => typeof record.data[key] === "string" ? record.data[key] : null;
const number = (record: TelemetryRecord, key: string): number | null => typeof record.data[key] === "number" ? record.data[key] : null;
const boolean = (record: TelemetryRecord, key: string): number | null => typeof record.data[key] === "boolean" ? Number(record.data[key]) : null;
const hash = (value: string): string => createHash("sha256").update(value).digest("hex");

export interface TelemetryIngestReceipt {
  duplicate: boolean;
  acceptedThroughSeq: number;
  recordsInserted: number;
  serverReceiveUtcNs: string;
}

export class TelemetrySequenceConflictError extends Error {}

export class TelemetryExperimentStore {
  readonly db: DatabaseSync;

  constructor(location: string) {
    if (location !== ":memory:") mkdirSync(dirname(location), { recursive: true });
    this.db = new DatabaseSync(location);
    if (location !== ":memory:") this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec(DDL);
  }

  ingest(batch: TelemetryBatch, receivedUtcNs: string): TelemetryIngestReceipt {
    const serialized = JSON.stringify(batch);
    const payloadHash = hash(serialized);
    const existing = this.db.prepare(`SELECT payload_hash FROM telemetry_ingest_batches WHERE host_id=? AND boot_id=? AND seq_start=? AND seq_end=?`).get(batch.host_id, batch.boot_id, batch.seq_start, batch.seq_end) as { payload_hash: string } | undefined;
    if (existing) {
      if (existing.payload_hash !== payloadHash) throw new TelemetrySequenceConflictError("batch sequence range was retried with different content");
      return { duplicate: true, acceptedThroughSeq: batch.seq_end, recordsInserted: 0, serverReceiveUtcNs: receivedUtcNs };
    }

    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.ensureHostAndBoot(batch, receivedUtcNs);
      for (const record of batch.records) this.insertRecord(batch, record);
      this.db.prepare(`INSERT INTO telemetry_ingest_batches VALUES (?, ?, ?, ?, ?, ?)`).run(batch.host_id, batch.boot_id, batch.seq_start, batch.seq_end, receivedUtcNs, payloadHash);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return { duplicate: false, acceptedThroughSeq: batch.seq_end, recordsInserted: batch.records.length, serverReceiveUtcNs: receivedUtcNs };
  }

  recordClockExchange(hostId: string, bootId: string, t0: string, t1: string, t2: string): void {
    this.db.prepare(`INSERT INTO telemetry_clock_exchanges (host_id, boot_id, t0_utc_ns, t1_utc_ns, t2_utc_ns) VALUES (?, ?, ?, ?, ?)`).run(hostId, bootId, t0, t1, t2);
  }

  status(): Record<string, unknown> {
    const hosts = Number((this.db.prepare("SELECT COUNT(*) AS n FROM telemetry_hosts").get() as { n: number }).n);
    const batches = Number((this.db.prepare("SELECT COUNT(*) AS n FROM telemetry_ingest_batches").get() as { n: number }).n);
    const records = Number((this.db.prepare("SELECT COUNT(*) AS n FROM telemetry_record_identity").get() as { n: number }).n);
    const latest = this.db.prepare("SELECT host_id, boot_id, seq_end, received_utc_ns FROM telemetry_ingest_batches ORDER BY received_utc_ns DESC LIMIT 1").get() ?? null;
    return { hosts, batches, records, latest };
  }

  nextSequence(hostId: string, bootId: string): number {
    const row = this.db.prepare("SELECT MAX(sequence) AS sequence FROM telemetry_record_identity WHERE host_id=? AND boot_id=?").get(hostId, bootId) as { sequence: number | null };
    return (row.sequence ?? -1) + 1;
  }

  hasHost(hostId: string): boolean {
    return this.db.prepare("SELECT 1 FROM telemetry_hosts WHERE host_id=? LIMIT 1").get(hostId) !== undefined;
  }

  getSetup(): ExperimentSetupType | null {
    const row = this.db.prepare("SELECT value FROM telemetry_experiment_meta WHERE key='setup'").get() as { value: string } | undefined;
    return row ? ExperimentSetup.parse(JSON.parse(row.value)) : null;
  }

  saveSetup(setup: ExperimentSetupType): void {
    const parsed = ExperimentSetup.parse(setup);
    this.db.prepare("INSERT INTO telemetry_experiment_meta (key, value) VALUES ('setup', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(parsed));
  }

  close(): void { this.db.close(); }

  private ensureHostAndBoot(batch: TelemetryBatch, receivedUtcNs: string): void {
    this.db.prepare(`INSERT INTO telemetry_hosts (host_id, role, display_name, last_seen_utc_ns) VALUES (?, ?, ?, ?) ON CONFLICT(host_id) DO UPDATE SET last_seen_utc_ns=excluded.last_seen_utc_ns`).run(batch.host_id, batch.host_id === "hero" ? "source" : "observer", batch.host_id.toUpperCase(), receivedUtcNs);
    this.db.prepare(`INSERT OR IGNORE INTO telemetry_boots (boot_id, host_id, qpc_frequency) VALUES (?, ?, ?)`).run(batch.boot_id, batch.host_id, batch.records[0]?.qpc_frequency ?? 1);
  }

  private insertRecord(batch: TelemetryBatch, record: TelemetryRecord): void {
    const payload = JSON.stringify(record);
    const payloadHash = hash(payload);
    const existing = this.db.prepare(`SELECT payload_hash FROM telemetry_record_identity WHERE host_id=? AND boot_id=? AND sequence=?`).get(batch.host_id, batch.boot_id, record.sequence) as { payload_hash: string } | undefined;
    if (existing) {
      if (existing.payload_hash !== payloadHash) throw new TelemetrySequenceConflictError(`sequence ${record.sequence} conflicts with durable data`);
      return;
    }
    this.db.prepare(`INSERT INTO telemetry_record_identity VALUES (?, ?, ?, ?, ?)`).run(batch.host_id, batch.boot_id, record.sequence, record.kind, payloadHash);
    const base = [batch.host_id, batch.boot_id, record.sequence, record.raid_id ?? null, record.phase ?? null, record.utc_ns, record.qpc_ticks, record.qpc_frequency, record.window_start_qpc, record.window_end_qpc, record.time_epoch];
    const flags = JSON.stringify(record.quality_flags);
    if (record.kind === "metric_1s") {
      this.db.prepare(`INSERT INTO telemetry_metric_1s VALUES (${Array(23).fill("?").join(",")})`).run(...base, number(record,"cpu_pct"), number(record,"process_cpu_pct"), number(record,"mem_used_mib"), number(record,"process_rss_mib"), number(record,"gpu_pct"), number(record,"vram_used_mib"), number(record,"disk_read_bps"), number(record,"disk_write_bps"), number(record,"nic_rx_bps"), number(record,"nic_tx_bps"), flags, JSON.stringify(record.data));
    } else if (record.kind === "frame_1s") {
      this.db.prepare(`INSERT INTO telemetry_frame_1s VALUES (${Array(26).fill("?").join(",")})`).run(...base, number(record,"frame_count"), number(record,"mean_ms"), number(record,"p50_ms"), number(record,"p95_ms"), number(record,"p99_ms"), number(record,"p999_ms"), number(record,"max_ms"), number(record,"hitch_33ms_count"), number(record,"hitch_50ms_count"), number(record,"hitch_100ms_count"), number(record,"dropped_count"), text(record,"present_mode"), text(record,"frame_type"), flags, JSON.stringify(record.data));
    } else if (record.kind === "probe") {
      this.db.prepare(`INSERT INTO telemetry_probe_samples VALUES (${Array(18).fill("?").join(",")})`).run(batch.host_id,batch.boot_id,record.sequence,record.raid_id ?? null,record.utc_ns,record.qpc_ticks,record.qpc_frequency,record.window_start_qpc,record.window_end_qpc,record.time_epoch,text(record,"target_kind"),text(record,"target_id"),number(record,"rtt_ms"),boolean(record,"success"),number(record,"timeout_ms"),text(record,"route_scope"),flags,JSON.stringify(record.data));
    } else if (record.kind === "event") {
      this.db.prepare(`INSERT INTO telemetry_events VALUES (${Array(14).fill("?").join(",")})`).run(batch.host_id,batch.boot_id,record.sequence,record.raid_id ?? null,record.utc_ns,record.qpc_ticks,record.qpc_frequency,record.window_start_qpc,record.window_end_qpc,record.time_epoch,text(record,"event_type"),text(record,"severity"),flags,JSON.stringify(record.data));
    } else if (record.kind === "agent_health") {
      this.db.prepare(`INSERT INTO telemetry_agent_health VALUES (${Array(18).fill("?").join(",")})`).run(batch.host_id,batch.boot_id,record.sequence,record.utc_ns,record.qpc_ticks,record.qpc_frequency,record.window_start_qpc,record.window_end_qpc,record.time_epoch,number(record,"cpu_pct"),number(record,"ram_mib"),number(record,"disk_write_bps"),number(record,"network_bps"),number(record,"queue_depth"),number(record,"dropped_records"),number(record,"ingest_delay_ms"),flags,JSON.stringify(record.data));
    } else if (record.kind === "config_snapshot") {
      const configHash = text(record, "config_hash");
      if (!configHash) throw new Error("config_snapshot requires config_hash");
      this.db.prepare(`INSERT OR IGNORE INTO telemetry_config_snapshots VALUES (?, ?, ?, ?)`).run(configHash, batch.host_id, record.utc_ns, JSON.stringify(record.data));
    } else if (record.kind === "game_run") {
      const runId = text(record, "run_id");
      if (!runId) throw new Error("game_run requires run_id");
      this.db.prepare(`INSERT OR REPLACE INTO telemetry_game_runs VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(runId,batch.host_id,batch.boot_id,number(record,"pid"),text(record,"process_start_utc_ns"),text(record,"process_end_utc_ns"),text(record,"game_build"),text(record,"end_reason"),JSON.stringify(record.data));
    } else if (record.kind === "raid") {
      const raidId = text(record, "raid_id");
      if (!raidId) throw new Error("raid requires raid_id");
      this.db.prepare(`INSERT OR REPLACE INTO telemetry_raids VALUES (${Array(14).fill("?").join(",")})`).run(raidId,text(record,"run_id"),text(record,"start_utc_ns"),text(record,"end_utc_ns"),text(record,"map"),text(record,"game_mode"),text(record,"server_host_id"),text(record,"endpoint_id"),text(record,"experiment_id"),text(record,"intended_condition_id"),text(record,"observed_condition_id"),text(record,"status"),flags,JSON.stringify(record.data));
    } else {
      this.db.prepare(`INSERT INTO telemetry_eft_segments VALUES (${Array(17).fill("?").join(",")})`).run(batch.host_id,batch.boot_id,record.sequence,record.raid_id ?? null,text(record,"server_host_id"),text(record,"endpoint_id"),text(record,"address_family"),boolean(record,"port_present"),number(record,"rtt_raw_ms"),number(record,"lose_raw"),number(record,"sent_raw"),number(record,"received_raw"),boolean(record,"is_primary_segment"),text(record,"parser_version"),text(record,"evidence_line_hash"),flags,JSON.stringify(record.data));
    }
  }
}
