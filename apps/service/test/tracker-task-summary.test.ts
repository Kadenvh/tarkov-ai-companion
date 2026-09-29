import { describe, expect, it } from "vitest";
import { buildTaskGraph, type Task } from "@tac/data-core";
import { trackerTaskSummary, type TrackerTaskState } from "../src/tracker-task-summary.js";

function task(id: string, options: Partial<Task> & Record<string, unknown> = {}): Task {
  return {
    id,
    name: id,
    trader: "trader",
    taskRequirements: [],
    traderRequirements: [],
    objectives: [],
    ...options,
  } as Task;
}

function summarize(tasks: Task[], states: TrackerTaskState[]) {
  return trackerTaskSummary({
    graph: buildTaskGraph(Object.fromEntries(tasks.map((entry) => [entry.id, entry]))),
    states,
    faction: "USEC",
    gameEdition: undefined,
    prestige: 0,
    editions: [],
  });
}

describe("trackerTaskSummary", () => {
  it("excludes failed tasks and recursively impossible dependents", () => {
    const tasks = [
      task("failed"),
      task("child", { taskRequirements: [{ task: "failed", status: ["complete"] }] }),
      task("grandchild", { taskRequirements: [{ task: "child", status: ["complete"] }] }),
      task("accepts-failure", { taskRequirements: [{ task: "failed", status: ["complete", "failed"] }] }),
    ];
    expect(summarize(tasks, [{ taskId: "failed", complete: true, failed: true }])).toEqual({ total: 1, completed: 0 });
  });

  it("counts successful completions and does not propagate invalidation through them", () => {
    const tasks = [
      task("winner"),
      task("alternative", {
        failConditions: [{ id: "fail", type: "taskStatus", task: "winner", status: ["complete"] }],
      }),
      task("alternative-child", { taskRequirements: [{ task: "alternative", status: ["complete"] }] }),
    ];
    const states = [
      { taskId: "winner", complete: true, failed: false },
      { taskId: "alternative", complete: true, failed: false },
    ];
    expect(summarize(tasks, states)).toEqual({ total: 3, completed: 2 });
  });

  it("excludes impossible failed-only branches after their prerequisite succeeds", () => {
    const tasks = [
      task("choice"),
      task("failure-route", { taskRequirements: [{ task: "choice", status: ["failed"] }] }),
    ];
    expect(summarize(tasks, [{ taskId: "choice", complete: true, failed: false }])).toEqual({ total: 1, completed: 1 });
  });

  it("applies faction, edition, and prestige filters", () => {
    const tasks = [
      task("normal", { factionName: "Any" }),
      task("bear", { factionName: "BEAR" }),
      task("other-edition"),
      task("future-prestige", { requiredPrestige: { prestigeLevel: 1 } }),
    ];
    const summary = trackerTaskSummary({
      graph: buildTaskGraph(Object.fromEntries(tasks.map((entry) => [entry.id, entry]))),
      states: [],
      faction: "USEC",
      gameEdition: 1,
      prestige: 0,
      editions: [
        { id: "selected", title: "Selected", value: 1 },
        { id: "other", title: "Other", value: 2, exclusiveTaskIds: ["other-edition"] },
      ],
    });
    expect(summary).toEqual({ total: 1, completed: 0 });
  });
});
