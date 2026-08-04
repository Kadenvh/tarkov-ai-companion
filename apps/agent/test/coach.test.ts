import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildBriefingEvidence, buildDebriefEvidence, deterministicBriefing, deterministicDebrief, generateGroundedBriefing } from "../src/coach.js";
import { BackendUnavailableError } from "../src/types.js";
import type { CompleteOptions, CompleteResult, ModelClient } from "../src/model.js";
import { ServiceClient } from "../src/service.js";
import { startStubService, type StubService } from "./stub-service.js";

let stub: StubService;
let service: ServiceClient;

beforeAll(async () => {
  stub = await startStubService();
  service = new ServiceClient(stub.url);
});
afterAll(async () => stub.close());

class DownClient implements ModelClient {
  readonly backend = "agent-sdk" as const;
  async available(): Promise<{ ok: boolean }> { return { ok: false }; }
  async complete(_opts: CompleteOptions): Promise<CompleteResult> {
    throw new BackendUnavailableError("offline", "log in");
  }
}

describe("grounded Coach evidence", () => {
  it("assembles the selected raid before narration", async () => {
    const packet = await buildBriefingEvidence(service, 2);
    expect(packet).toMatchObject({ kind: "briefing", raidIndex: 2, map: "shoreline", planHash: "stub-plan-hash-1" });
    expect(packet.tasks.map((task) => task.name)).toContain("Spa Tour - Part 1");
    expect(packet.sources.map((source) => source.id)).toEqual(["plan", "preparation", "foresight", "progression"]);
    expect(deterministicBriefing(packet)).toContain("[plan]");
  });

  it("does not leak unrelated horizon preparation into Raid 1", async () => {
    const packet = await buildBriefingEvidence(service, 1);
    expect(packet.preparation.map((item) => item.name)).toEqual(["Salewa first aid kit"]);
  });

  it("assembles outcome, captured plan, review, and next action", async () => {
    const packet = await buildDebriefEvidence(service);
    expect(packet.raid).toMatchObject({ id: 42, map: "customs", outcome: "survived", durationSec: 1680 });
    expect(packet.planned?.tasks).toEqual(["Background Check"]);
    expect(packet.review?.objectivesAdvanced).toEqual(["Secure the bronze pocket watch"]);
    expect(packet.next?.map).toBe("customs");
    expect(deterministicDebrief(packet)).toMatch(/\[ledger\].*\[plan\]/);
  });

  it("returns the authoritative deterministic briefing when the model is unavailable", async () => {
    const result = await generateGroundedBriefing(new DownClient(), service, 1);
    expect(result.generatedBy).toBe("deterministic");
    expect(result.narrative).toContain("Background Check");
    expect(result.modelError).toContain("offline");
  });
});
