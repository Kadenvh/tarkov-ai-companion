import { describe, expect, it } from "vitest";
import { TelemetryExperimentStore } from "@tac/state-engine";
import { ZoeObserver } from "../src/zoe-observer.js";

describe("ZOE experiment observer", () => {
  it("stores system and self-health samples without inventing unavailable counters", () => {
    const store = new TelemetryExperimentStore(":memory:");
    const observer = new ZoeObserver(store);
    observer.sample();

    expect(store.status()).toMatchObject({ hosts: 1, batches: 1, records: 2 });
    expect(store.db.prepare("SELECT gpu_pct, nic_rx_bps FROM telemetry_metric_1s").get()).toEqual({ gpu_pct: null, nic_rx_bps: null });
    expect(store.db.prepare("SELECT queue_depth, dropped_records FROM telemetry_agent_health").get()).toEqual({ queue_depth: 0, dropped_records: 0 });
    store.close();
  });
});
