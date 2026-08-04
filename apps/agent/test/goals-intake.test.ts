import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { intakeGoals } from "../src/goals-intake.js";
import { MockClient } from "../src/model.js";
import { ServiceClient } from "../src/service.js";
import { startStubService, type StubService } from "./stub-service.js";

let stub: StubService;
let service: ServiceClient;

beforeAll(async () => {
  stub = await startStubService();
  service = new ServiceClient(stub.url);
});
afterAll(async () => {
  await stub.close();
});

describe("NL goals intake (M4.2)", () => {
  it("extracts goals and story guards without turning map taste into utility", async () => {
    const result = await intakeGoals(new MockClient(), service, "Kappa + Savior before prestige, hate Lighthouse");

    // kappa goal
    expect(result.goals).toContainEqual({ type: "kappa" });
    // story-ending guard note mentioning the ending by name
    expect(result.notes.some((n) => /savior/i.test(n))).toBe(true);
  });

  it("persists the extraction through the contracted set_goals tool (POST /api/goals)", async () => {
    const before = stub.goalsPosts.length;
    await intakeGoals(new MockClient(), service, "Kappa + Savior before prestige, hate Lighthouse");
    expect(stub.goalsPosts.length).toBe(before + 1);
    expect(stub.goalsPosts.at(-1)).toMatchObject({
      goals: [{ type: "kappa" }],
    });
    expect(stub.goalsPosts.at(-1)).not.toHaveProperty("weights");
  });

  it("extracts level + lightkeeper goals while ignoring map preference", async () => {
    const result = await intakeGoals(new MockClient(), service, "get to level 40 and lightkeeper, love customs");
    expect(result.goals).toContainEqual({ type: "level", level: 40 });
    expect(result.goals).toContainEqual({ type: "lightkeeper" });
  });

  it("recovers when the first forced tool call fails validation (in-loop retry)", async () => {
    const client = new MockClient({ badFirstForcedCall: true });
    const result = await intakeGoals(client, service, "Kappa please");
    expect(result.goals).toContainEqual({ type: "kappa" });
    // the invalid attempt and the corrected attempt are both recorded
    const emitCalls = result.toolCalls.filter((c) => c.tool === "emit_goals");
    expect(emitCalls.length).toBeGreaterThanOrEqual(2);
  });

  it("reports set_goals in the tool-call trail", async () => {
    const result = await intakeGoals(new MockClient(), service, "Kappa please");
    expect(result.toolCalls.map((c) => c.tool)).toContain("set_goals");
  });
});
