import { describe, expect, it } from "vitest";
import type { TaskGraphEdge, TaskGraphNode } from "../src/api/types";
import { dependencyChainIds, layoutTaskGraph, nearbyTaskIds, sortTaskNodes, summarizeTaskGroups } from "../src/lib/taskGraph";

const node = (id: string, name = id): TaskGraphNode => ({
  id,
  name,
  trader: { id: "trader", name: "Trader" },
  map: null,
  minPlayerLevel: 1,
  faction: "Any",
  status: "blocked",
  statusSource: "derived",
  goalPath: false,
  kappaRequired: false,
  lightkeeperRequired: false,
  wikiLink: null,
  directUnlocks: 0,
});

const edges: TaskGraphEdge[] = [
  { from: "a", to: "b", kind: "requirement", statuses: ["complete"] },
  { from: "b", to: "c", kind: "requirement", statuses: ["complete"] },
  { from: "c", to: "d", kind: "requirement", statuses: ["complete"] },
];

describe("task graph layout", () => {
  it("places dependencies top-to-bottom", () => {
    const positions = new Map(layoutTaskGraph([node("a"), node("b"), node("c")], edges).nodes.map((entry) => [entry.id, entry]));
    expect(positions.get("a")!.y).toBeLessThan(positions.get("b")!.y);
    expect(positions.get("b")!.y).toBeLessThan(positions.get("c")!.y);
  });

  it("limits focused neighborhoods by hop count", () => {
    expect([...nearbyTaskIds(edges, "b", 1)].sort()).toEqual(["a", "b", "c"]);
    expect([...nearbyTaskIds(edges, "b", 2)].sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("finds the complete connected dependency chain", () => {
    const separate: TaskGraphEdge = { from: "x", to: "y", kind: "requirement", statuses: ["complete"] };
    const sibling: TaskGraphEdge = { from: "a", to: "z", kind: "requirement", statuses: ["complete"] };
    expect([...dependencyChainIds([...edges, separate, sibling], "b")].sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("sorts the shared task workspace by impact", () => {
    const tasks = [node("low", "Low"), { ...node("high", "High"), directUnlocks: 5 }];
    expect(sortTaskNodes(tasks, "impact", true).map((task) => task.id)).toEqual(["high", "low"]);
  });

  it("summarizes task groups for trader and map lenses", () => {
    const tasks = [
      { ...node("a"), status: "available" as const, directUnlocks: 2 },
      { ...node("b"), status: "completed" as const, directUnlocks: 1 },
    ];
    expect(summarizeTaskGroups(tasks, "trader")).toMatchObject([
      { id: "trader", name: "Trader", actionable: 1, completed: 1, impact: 3 },
    ]);
    expect(summarizeTaskGroups(tasks, "map")[0]).toMatchObject({ id: "any", name: "Any location" });
  });

  it("does not count unverifiable trader-gated tasks as actionable", () => {
    const tasks = [{ ...node("unknown"), status: "unverified" as const }];
    expect(summarizeTaskGroups(tasks, "trader")[0]?.actionable).toBe(0);
  });
});
