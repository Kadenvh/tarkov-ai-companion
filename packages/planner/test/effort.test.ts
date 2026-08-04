import { describe, expect, it } from "vitest";
import type { Task } from "@tac/data-core";
import { analyzeTaskEffort } from "../src/effort.js";

function task(objectives: unknown[]): Task {
  return {
    id: "task",
    name: "Task",
    objectives,
  } as unknown as Task;
}

describe("task effort", () => {
  it("estimates multi-raid shooting progress from objective counts", () => {
    const result = analyzeTaskEffort(
      task([{ id: "kills", type: "shoot", count: 15, description: "Eliminate PMCs" }]),
      new Map([["kills", { count: 6, complete: false }]]),
    );

    expect(result.intent).toBe("progress");
    expect(result.estimatedRaids).toBe(3);
    expect(result.targets).toEqual([
      { id: "kills", description: "Eliminate PMCs", maps: [], current: 6, target: 15, estimatedRaids: 3, baselineRaids: 3 },
    ]);
    expect(result.feasibility).toMatchObject({
      confidence: "medium",
      bottleneck: "Eliminate PMCs",
    });
  });

  it("adds remaining extracts across multi-map objectives", () => {
    const result = analyzeTaskEffort(
      task([
        { id: "a", type: "extract", count: 1, description: "Extract Customs" },
        { id: "b", type: "extract", count: 1, description: "Extract Woods" },
      ]),
      new Map([
        ["a", { count: 1, complete: true }],
        ["b", { count: 0, complete: false }],
      ]),
    );

    expect(result.intent).toBe("complete");
    expect(result.estimatedRaids).toBe(1);
    expect(result.targets).toHaveLength(1);
  });

  it("treats a simple visit objective as completable in one raid", () => {
    const result = analyzeTaskEffort(
      task([{ id: "visit", type: "visit", count: 1 }]),
      new Map(),
    );

    expect(result).toMatchObject({ intent: "complete", estimatedRaids: 1 });
    expect(result.targets[0]?.description).toBe("Visit the objective");
    expect(result.targets[0]?.estimatedRaids).toBe(1);
    expect(result.feasibility.confidence).toBe("high");
  });

  it("surfaces restrictive objective conditions and lowers confidence", () => {
    const result = analyzeTaskEffort(
      task([{
        id: "restricted",
        type: "shoot",
        count: 10,
        maps: ["Woods"],
        distance: 80,
        usingWeapon: ["weapon-id"],
        timeFromHour: 22,
      }]),
    );

    expect(result.feasibility.confidence).toBe("low");
    expect(result.feasibility.constraints).toEqual([
      "Map: Woods",
      "Distance: 80m+",
      "Specific weapon and compatible ammo required",
      "Time-window restricted",
    ]);
  });

  it("applies review-confirmed objective pace only after the sample floor", () => {
    const result = analyzeTaskEffort(
      task([{ id: "kills", type: "shoot", count: 6, description: "Eliminate PMCs" }]),
      new Map(),
      {
        enabled: true,
        minimumSamples: 3,
        objectives: { kills: { attempts: 4, advances: 1, lastObservedAt: "2026-08-01T00:00:00Z" } },
        maps: {},
      },
    );

    expect(result.targets[0]).toMatchObject({
      baselineRaids: 2,
      estimatedRaids: 6,
      observed: { source: "objective", attempts: 4, advances: 1, smoothedHitRate: 0.333 },
    });
    expect(result.feasibility.calibration).toMatchObject({ applied: true, samples: 4 });
  });
});
