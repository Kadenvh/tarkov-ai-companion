import { afterEach, describe, expect, it } from "vitest";
import { openProfile, type TarkovTrackerProgress } from "@tac/state-engine";
import { createReconciliation, findProgressDifferences, findRegressions } from "../src/progression-source.js";

const stores: ReturnType<typeof openProfile>[] = [];

afterEach(() => {
  for (const store of stores.splice(0)) store.close();
});

function progress(): TarkovTrackerProgress {
  return {
    tasksProgress: [{ id: "task-a", complete: false, failed: false }],
    taskObjectivesProgress: [{ id: "objective-a", complete: true, count: 3 }],
    hideoutModulesProgress: [],
    hideoutPartsProgress: [],
  };
}

describe("progress reconciliation", () => {
  it("reports only existing local values that upstream supersedes", () => {
    const store = openProfile("test-regular", { memory: true });
    stores.push(store);
    store.setTaskState("task-a", { complete: true, failed: false });
    store.setObjectiveState("objective-a", { complete: false, count: 1 });

    expect(findProgressDifferences(store, progress())).toEqual([
      {
        kind: "task",
        id: "task-a",
        local: { complete: true, failed: false },
        upstream: { complete: false, failed: false },
      },
      {
        kind: "objective",
        id: "objective-a",
        local: { complete: false, count: 1 },
        upstream: { complete: true, count: 3 },
      },
    ]);
  });

  it("does not call a first upstream seed a conflict", () => {
    const store = openProfile("test-regular", { memory: true });
    stores.push(store);
    expect(findProgressDifferences(store, progress())).toEqual([]);
  });

  it("treats completed upstream state as progress when local logs marked the task failed", () => {
    expect(findRegressions([{
      kind: "task",
      id: "task-a",
      local: { complete: false, failed: true },
      upstream: { complete: true, failed: false },
    }])).toEqual([]);
  });

  it("records the authority and write-owner contract", () => {
    const applied = { tasks: 1, objectives: 0, hideout: 0, traders: 0, level: false, faction: false };
    const receipt = createReconciliation(applied, [], false, "2026-07-30T12:00:00.000Z");
    expect(receipt).toMatchObject({
      source: "tarkovtracker",
      authority: "upstream",
      writeOwner: "tarkovmonitor",
      observedAt: "2026-07-30T12:00:00.000Z",
      differences: { total: 0, truncated: false },
    });
  });
});
