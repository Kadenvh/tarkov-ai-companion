import { z } from "zod";

export const TelemetryQualityFlag = z.enum([
  "SOURCE_MISSING", "STALE", "CLOCK_UNCERTAIN", "TIME_EPOCH_CHANGED",
  "COUNTER_RESET", "COVERAGE_LOW", "PARSER_ESTIMATED", "SERVER_STATS_MISSING",
  "SHORT_RAID", "MULTI_SEGMENT", "CONDITION_MISMATCH", "GAMEFIRST_ACTIVE",
  "MULTIPLE_ACCELERATORS", "CONFIG_EPOCH_CHANGED", "UPDATER_ACTIVE",
  "ROUTE_CHANGED", "ZOE_LOAD_UNKNOWN",
]);

export const TelemetryRecordKind = z.enum([
  "metric_1s", "frame_1s", "probe", "event", "agent_health",
  "config_snapshot", "game_run", "raid", "eft_segment",
]);

const FORBIDDEN_DATA_KEYS = new Set([
  "raw_log_line", "account_token", "session_token", "player_id",
  "public_ip", "command_line", "packet_payload",
]);

const TimestampFields = z.object({
  utc_ns: z.string().regex(/^\d+$/),
  qpc_ticks: z.string().regex(/^\d+$/),
  qpc_frequency: z.number().int().positive(),
  sequence: z.number().int().nonnegative(),
  window_start_qpc: z.string().regex(/^\d+$/),
  window_end_qpc: z.string().regex(/^\d+$/),
  time_epoch: z.number().int().nonnegative(),
});

export const TelemetryRecord = TimestampFields.extend({
  kind: TelemetryRecordKind,
  raid_id: z.string().max(128).nullable().optional(),
  phase: z.enum(["LOBBY", "MATCHMAKING", "LOADING", "FIRST_120S", "STEADY", "FULL_GAMEPLAY", "POST_RAID"]).nullable().optional(),
  quality_flags: z.array(TelemetryQualityFlag).default([]),
  data: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
}).strict();

export const TelemetryBatch = z.object({
  schema_version: z.literal(1),
  host_id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
  boot_id: z.string().uuid(),
  seq_start: z.number().int().nonnegative(),
  seq_end: z.number().int().nonnegative(),
  sent_utc_ns: z.string().regex(/^\d+$/),
  records: z.array(TelemetryRecord).max(128),
}).strict().superRefine((batch, ctx) => {
  if (batch.seq_end < batch.seq_start) ctx.addIssue({ code: "custom", message: "seq_end must be >= seq_start" });
  const expected = batch.seq_end - batch.seq_start + 1;
  if (batch.records.length !== expected) ctx.addIssue({ code: "custom", message: "record count must match the sequence range" });
  batch.records.forEach((record, index) => {
    if (record.sequence !== batch.seq_start + index) ctx.addIssue({ code: "custom", message: "records must be contiguous and ordered", path: ["records", index, "sequence"] });
    if (BigInt(record.window_end_qpc) < BigInt(record.window_start_qpc)) ctx.addIssue({ code: "custom", message: "window_end_qpc must be >= window_start_qpc", path: ["records", index] });
    for (const key of Object.keys(record.data)) {
      if (FORBIDDEN_DATA_KEYS.has(key.toLowerCase())) ctx.addIssue({ code: "custom", message: `${key} is forbidden in telemetry payloads`, path: ["records", index, "data", key] });
    }
  });
});

export const ClockExchangeRequest = z.object({
  schema_version: z.literal(1),
  host_id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
  boot_id: z.string().uuid(),
  t0_utc_ns: z.string().regex(/^\d+$/),
}).strict();

export const BaselineGate = z.enum(["UPDATES_IN_PROGRESS", "UPDATED_VERIFIED", "DEFERRED_FROZEN"]);
export const GameFirstMode = z.enum(["UNKNOWN", "DORMANT", "OBSERVE_ONLY", "MANAGED"]);
export const ExperimentSetup = z.object({
  baseline_gate: BaselineGate,
  hero: z.object({
    bios_version: z.string().max(64).nullable(),
    nic_driver_version: z.string().max(64).nullable(),
    gamefirst_mode: GameFirstMode,
    gamefirst_profile: z.string().max(128).nullable(),
    gamefirst_policy_hash: z.string().max(128).nullable(),
    gamefirst_router_boost: z.boolean().nullable(),
    gamefirst_observer_qualified: z.boolean().nullable(),
  }).strict(),
  selected_regions: z.array(z.string().max(80)).max(8),
  zoe_mode: z.enum(["QUIET", "COMPANION", "STREAMING", "AI_LOAD", "OTHER"]),
  notes: z.string().max(2000),
  updated_at: z.string().datetime(),
}).strict();

export type TelemetryBatch = z.infer<typeof TelemetryBatch>;
export type TelemetryRecord = z.infer<typeof TelemetryRecord>;
export type ClockExchangeRequest = z.infer<typeof ClockExchangeRequest>;
export type ExperimentSetup = z.infer<typeof ExperimentSetup>;
