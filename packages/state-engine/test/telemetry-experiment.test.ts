import { describe, expect, it } from "vitest";
import { TelemetryBatch } from "@tac/shared";
import { TelemetryExperimentStore, TelemetrySequenceConflictError } from "../src/telemetry-experiment.js";

const bootId = "b60be71c-56ac-4c9f-8edf-10546527e197";

function batch(cpuPct = 12.5) {
  return TelemetryBatch.parse({
    schema_version: 1, host_id: "hero", boot_id: bootId,
    seq_start: 10, seq_end: 11, sent_utc_ns: "1780000000000000000",
    records: [
      {
        kind: "metric_1s", utc_ns: "1780000000000000000", qpc_ticks: "1000", qpc_frequency: 10_000_000,
        sequence: 10, window_start_qpc: "900", window_end_qpc: "1000", time_epoch: 1,
        quality_flags: [], data: { cpu_pct: cpuPct, gpu_pct: null, nic_tx_bps: 1024 },
      },
      {
        kind: "frame_1s", utc_ns: "1780000001000000000", qpc_ticks: "1100", qpc_frequency: 10_000_000,
        sequence: 11, window_start_qpc: "1001", window_end_qpc: "1100", time_epoch: 1,
        raid_id: "raid-1", phase: "FIRST_120S", quality_flags: ["SOURCE_MISSING"],
        data: { frame_count: 120, p99_ms: 16.7, p999_ms: 25.4, frame_type: "displayed" },
      },
    ],
  });
}

describe("dual-PC telemetry experiment store", () => {
  it("durably accepts an ordered batch and treats an identical retry as idempotent", () => {
    const store = new TelemetryExperimentStore(":memory:");
    const first = store.ingest(batch(), "1780000002000000000");
    const retry = store.ingest(batch(), "1780000003000000000");
    expect(first).toMatchObject({ duplicate: false, acceptedThroughSeq: 11, recordsInserted: 2 });
    expect(retry).toMatchObject({ duplicate: true, acceptedThroughSeq: 11, recordsInserted: 0 });
    expect(store.status()).toMatchObject({ hosts: 1, batches: 1, records: 2 });
    expect(store.hasHost("hero")).toBe(true);
    expect(store.hasHost("zoe")).toBe(false);
    expect(store.db.prepare("SELECT gpu_pct FROM telemetry_metric_1s").get()).toEqual({ gpu_pct: null });
    store.close();
  });

  it("rejects sequence reuse with different content", () => {
    const store = new TelemetryExperimentStore(":memory:");
    store.ingest(batch(), "1780000002000000000");
    expect(() => store.ingest(batch(99), "1780000003000000000")).toThrow(TelemetrySequenceConflictError);
    store.close();
  });

  it("rejects noncontiguous envelopes before storage", () => {
    expect(TelemetryBatch.safeParse({ ...batch(), seq_end: 12 }).success).toBe(false);
  });

  it("rejects explicitly forbidden identity and raw-content fields", () => {
    const raw = batch() as unknown as { records: Array<{ data: Record<string, unknown> }> };
    raw.records[0]!.data.public_ip = "203.0.113.10";
    expect(TelemetryBatch.safeParse(raw).success).toBe(false);
  });

  it("persists the manual ZOE-to-HERO experiment handoff", () => {
    const store = new TelemetryExperimentStore(":memory:");
    expect(store.getSetup()).toBeNull();
    const setup = {
      baseline_gate: "UPDATES_IN_PROGRESS" as const,
      hero: {
        bios_version: null,
        nic_driver_version: null,
        gamefirst_mode: "UNKNOWN" as const,
        gamefirst_profile: null,
        gamefirst_policy_hash: null,
        gamefirst_router_boost: null,
        gamefirst_observer_qualified: null,
      },
      selected_regions: [],
      zoe_mode: "COMPANION" as const,
      notes: "BIOS and LAN updates are in progress on HERO.",
      updated_at: "2026-09-01T00:00:00.000Z",
    };
    store.saveSetup(setup);
    expect(store.getSetup()).toEqual(setup);
    store.close();
  });
});
