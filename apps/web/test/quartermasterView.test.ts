import { describe, expect, it } from "vitest";
import {
  buildPreparationLanes,
  explainReasons,
  longTermItems,
  planTotals,
} from "../src/lib/quartermasterView";
import type { AcquisitionItem, AcquisitionPlan } from "../src/api/types";

function item(partial: Partial<AcquisitionItem>): AcquisitionItem {
  return {
    itemId: "x",
    name: "Item",
    count: 1,
    fir: false,
    reusable: false,
    forTasks: [],
    route: { kind: "flea", detail: "flea" },
    alternatives: [],
    reasons: [],
    ownedCount: 0,
    shortage: 1,
    remainingCostRubles: 0,
    replacementExposureRubles: 0,
    ready: false,
    status: "acquire",
    craftAvailable: false,
    ...partial,
  };
}

const PLAN: AcquisitionPlan = {
  raids: 5,
  totalRubles: 123_456,
  craftSchedule: [{ itemId: "c1", station: "Workbench", startBy: "2026-07-11T18:00:00Z", minutes: 90 }],
  economy: {
    budgetRubles: null,
    requiredSpendRubles: 123_456,
    budgetRemainingRubles: null,
    budgetShortfallRubles: 0,
    replacementExposureRubles: 0,
    maxLossRubles: null,
    overLossLimitRubles: 0,
    immediateLines: 5,
    readyLines: 0,
  },
  items: [
    item({ itemId: "fir1", fir: true, count: 3, route: { kind: "find-in-raid", detail: "Customs", raidIndex: 2 } }),
    item({ itemId: "flea1", count: 2, remainingCostRubles: 20_000, route: { kind: "flea", detail: "flea", unitCost: 10_000, totalCost: 20_000 } }),
    item({ itemId: "craft1", remainingCostRubles: 5_000, route: { kind: "craft", detail: "Workbench", craftStation: "Workbench", craftMinutes: 90, totalCost: 5_000 } }),
    item({ itemId: "flea2", remainingCostRubles: 7_000, route: { kind: "flea", detail: "flea", unitCost: 7_000, totalCost: 7_000 } }),
    item({ itemId: "trader1", remainingCostRubles: 12_000, route: { kind: "trader", detail: "Therapist LL2", totalCost: 12_000 } }),
  ],
};

describe("planTotals", () => {
  it("computes header totals from the plan", () => {
    expect(planTotals(PLAN)).toEqual({
      totalRubles: 123_456,
      itemLines: 5,
      units: 8,
      firLines: 1,
      craftLines: 1,
      raids: 5,
    });
  });

  it("degrades to zeros without a plan", () => {
    expect(planTotals(null).totalRubles).toBe(0);
    expect(planTotals(null).itemLines).toBe(0);
  });

  it("renders legacy service responses during a rolling restart", () => {
    const legacy = {
      raids: 1,
      totalRubles: 9_000,
      craftSchedule: [],
      items: [
        {
          itemId: "legacy",
          name: "Legacy item",
          count: 1,
          fir: false,
          forTasks: [],
          route: { kind: "trader", detail: "Trader", totalCost: 9_000 },
          alternatives: [],
          reasons: [],
        },
      ],
    } as unknown as AcquisitionPlan;
    expect(planTotals(legacy).totalRubles).toBe(9_000);
    expect(buildPreparationLanes(legacy)[0]?.totalRubles).toBe(9_000);
  });
});

describe("buildPreparationLanes", () => {
  it("turns the acquisition list into raid-bound acquire and find actions", () => {
    const lanes = buildPreparationLanes(PLAN);
    expect(lanes.map((lane) => lane.raid)).toEqual([1, 2]);
    expect(lanes[0]?.acquire.map((entry) => entry.itemId)).toEqual([
      "flea1",
      "craft1",
      "flea2",
      "trader1",
    ]);
    expect(lanes[0]?.find).toEqual([]);
    expect(lanes[0]?.totalRubles).toBe(44_000);
    expect(lanes[1]?.find.map((entry) => entry.itemId)).toEqual(["fir1"]);
  });

  it("returns no lanes without a plan", () => {
    expect(buildPreparationLanes(null)).toEqual([]);
  });

  it("keeps long-term hand-ins out of immediate raid readiness", () => {
    const longTerm = item({ itemId: "collector", reasons: ["long-term:free-task"] });
    const plan = { ...PLAN, items: [...PLAN.items, longTerm] };
    expect(buildPreparationLanes(plan).flatMap((lane) => [...lane.acquire, ...lane.find])).not.toContain(
      longTerm,
    );
    expect(longTermItems(plan)).toEqual([longTerm]);
  });
});

describe("explainReasons", () => {
  it("translates machine reasons into readable why-lines", () => {
    const lines = explainReasons(
      item({
        reasons: [
          "needed-by:raid-3",
          "fir-required",
          "required-key",
          "required-marker",
          "route:find-in-raid:fir-required",
          "skipped-cheaper:flea:level-gate-25",
          "route:trader:cheapest-feasible",
        ],
      }),
    );
    expect(lines).toEqual([
      "Needed before raid 3",
      "Must be Found in Raid — purchases don't count",
      "Required key for a planned objective",
      "Required marker for a planned objective",
      "A cheaper flea route exists but is gated (level-gate-25)",
      "Cheapest route you can use right now: trader",
    ]);
  });

  it("passes unknown reasons through verbatim (never hides information)", () => {
    expect(explainReasons(item({ reasons: ["some-new-reason"] }))).toEqual(["some-new-reason"]);
  });
});
