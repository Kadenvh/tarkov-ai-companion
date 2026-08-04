import { describe, expect, it } from "vitest";
import { applyPreparationState, type AcquisitionPlan, type PreparationState } from "../src/index.js";

const state = (over: Partial<PreparationState> = {}): PreparationState => ({
  schemaVersion: 1,
  budgetRubles: null,
  maxLossRubles: null,
  owned: {},
  ready: [],
  updatedAt: null,
  ...over,
});

const plan: AcquisitionPlan = {
  raids: 1,
  totalRubles: 50_000,
  craftSchedule: [],
  items: [
    {
      itemId: "med",
      name: "Medical item",
      count: 3,
      fir: false,
      reusable: false,
      forTasks: [],
      route: { kind: "trader", detail: "Therapist", unitCost: 10_000, totalCost: 30_000 },
      alternatives: [],
      reasons: ["needed-by:raid-1"],
    },
    {
      itemId: "fir",
      name: "FIR item",
      count: 2,
      fir: true,
      reusable: false,
      forTasks: [],
      route: { kind: "find-in-raid", detail: "Find it", raidIndex: 1 },
      alternatives: [{ kind: "craft", detail: "Workbench", unitCost: 5_000, totalCost: 10_000 }],
      reasons: ["needed-by:raid-1", "fir-required"],
    },
    {
      itemId: "armor",
      name: "Required armor",
      count: 1,
      fir: false,
      reusable: true,
      forTasks: [],
      route: { kind: "flea", detail: "Flea", unitCost: 20_000, totalCost: 20_000 },
      alternatives: [],
      reasons: ["needed-by:raid-1", "required-equipment"],
    },
  ],
};

describe("applyPreparationState", () => {
  it("uses total ownership for ordinary needs and only FIR ownership for FIR needs", () => {
    const result = applyPreparationState(plan, state({
      owned: {
        med: { total: 2, fir: 1 },
        fir: { total: 5, fir: 1 },
      },
    }));
    expect(result.items[0]).toMatchObject({ ownedCount: 2, shortage: 1, remainingCostRubles: 10_000 });
    expect(result.items[1]).toMatchObject({ ownedCount: 1, shortage: 1, status: "find" });
  });

  it("reports budget shortfall and required-equipment replacement exposure", () => {
    const result = applyPreparationState(plan, state({ budgetRubles: 15_000, maxLossRubles: 10_000 }));
    expect(result.economy).toMatchObject({
      requiredSpendRubles: 50_000,
      budgetShortfallRubles: 35_000,
      replacementExposureRubles: 20_000,
      overLossLimitRubles: 10_000,
    });
  });

  it("lets an explicit confirmation cover a line without fabricating ownership", () => {
    const result = applyPreparationState(plan, state({ ready: ["med:normal"] }));
    expect(result.items[0]).toMatchObject({ ready: true, status: "ready", ownedCount: 0, shortage: 3 });
    expect(result.economy.readyLines).toBe(1);
  });
});
