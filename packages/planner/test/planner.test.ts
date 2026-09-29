import { beforeAll, describe, expect, it } from "vitest";
import { buildTaskGraph, loadWorld, KAPPA_REWORK, type LoadedWorld, type Task } from "@tac/data-core";
import { LevelCurve } from "../src/levels.js";
import { PlayerState, toSim } from "../src/state.js";
import { compileProgressionGoals, resolveGoalTasks } from "../src/goals.js";
import { buildPlan, DEFAULT_WEIGHTS } from "../src/director.js";
import { availableTasks } from "../src/availability.js";
import {
  taskExclusivityWarnings,
  endingReachability,
  xpGateStalls,
  planXpGateStalls,
} from "../src/foresight.js";
import type { Plan } from "../src/director.js";
import type { TaskGraph } from "@tac/data-core";

let world: LoadedWorld;
let curve: LevelCurve;

beforeAll(() => {
  world = loadWorld("regular");
  curve = new LevelCurve(world.playerLevels);
});

const freshSim = () =>
  toSim(PlayerState.parse({ level: 1, gameMode: "regular", faction: "USEC" }), (l) => curve.xpForLevel(l));

describe("level curve", () => {
  it("maps XP thresholds both directions (flea gate at 15)", () => {
    expect(curve.maxLevel).toBe(79);
    const xp15 = curve.xpForLevel(15);
    expect(curve.levelForXp(xp15)).toBe(15);
    expect(curve.levelForXp(xp15 - 1)).toBe(14);
  });
});

describe("goal resolution", () => {
  it("kappa resolves to the 1.1 rework anchors + closure, not the legacy 257-flag path", () => {
    const kappa = resolveGoalTasks(world.graph, [{ type: "kappa" }]);
    // the three fixed anchors and exactly one Chemical-triad branch are targets
    for (const id of KAPPA_REWORK.anchorTasks) expect(kappa.has(id)).toBe(true);
    const triad = KAPPA_REWORK.anchorAlternatives[0]!;
    expect(triad.filter((id) => kappa.has(id))).toHaveLength(1);
    // Overlay 1.66 filters 26 disabled legacy Kappa rows from the raw 257 flags.
    const flagged = Object.values(world.graph.tasks).filter((t) => t.kappaRequired).length;
    expect(flagged).toBe(231);
    expect(kappa.size).toBeGreaterThan(KAPPA_REWORK.anchorTasks.length + 1);
    expect(kappa.size).toBeLessThan(flagged / 2);
  });

  it("kappa OR-group follows the player's own branch choice", () => {
    const bigCustomer = "597a171586f77405ba6887d3";
    const chosen = resolveGoalTasks(world.graph, [{ type: "kappa" }], {
      completed: new Set([bigCustomer]),
      failed: new Set(),
    });
    expect(chosen.has(bigCustomer)).toBe(true);
    expect(chosen.has("597a0f5686f774273b74f676")).toBe(false); // Chemical - Part 4 not dragged in
  });

  it("falls back to legacy kappaRequired flags when the graph predates the rework ids", () => {
    const pruned = { ...world.graph.tasks };
    delete pruned[KAPPA_REWORK.anchorTasks[0]!];
    const legacyGraph = buildTaskGraph(pruned);
    const kappa = resolveGoalTasks(legacyGraph, [{ type: "kappa" }]);
    const flagged = Object.values(legacyGraph.tasks).filter((t) => t.kappaRequired).length;
    expect(kappa.size).toBeGreaterThanOrEqual(flagged);
  });

  it("compiles the explicit story OR gate for Network Provider", () => {
    const compiled = compileProgressionGoals(
      world,
      [{ type: "tasks", ids: ["625d6ff5ddc94657c21a1625"] }],
    );

    expect(compiled.storyAlternativeGates).toEqual([
      {
        taskId: "625d6ff5ddc94657c21a1625",
        semantics: "any",
        chapterIds: ["batya", "the-ticket"],
      },
    ]);
    expect(compiled.blockers).toEqual([]);
  });

  it("compiles selected endings in the story namespace", () => {
    const compiled = compileProgressionGoals(world, [{ type: "ending", endingId: "savior" }]);

    expect(compiled.taskIds).toEqual([]);
    const objectiveIds = compiled.storyTargets.map((target) => target.objectiveId).filter(Boolean);
    expect(objectiveIds).toContain("the-ticket-main-10");
    expect(objectiveIds.length).toBeGreaterThan(40);
    expect(compiled.blockers).toEqual([]);
  });

  it("keeps current prestige requirements staged instead of flattening future resets", () => {
    const compiled = compileProgressionGoals(
      world,
      [{ type: "prestige", level: 4 }],
      { completed: new Set(), failed: new Set(), prestige: 3 },
    );

    expect(compiled.prestigeStages).toHaveLength(1);
    expect(compiled.prestigeStages[0]).toMatchObject({ level: 4 });
    expect(compiled.prestigeStages[0]!.taskIds).toHaveLength(1);
    expect(compiled.prestigeStages[0]!.storyTargets).toEqual([]);
    expect(compiled.blockers).toEqual([]);
  });

  it("blocks unsupported ending and prestige targets", () => {
    const compiled = compileProgressionGoals(world, [
      { type: "ending", endingId: "unknown" },
      { type: "prestige", level: 7 },
    ]);

    expect(compiled.blockers).toContain("Ending unknown has no canonical objective targets.");
    expect(compiled.blockers).toContain("Prestige 7 exceeds the 6 canonical levels.");
  });
});

describe("kappa loyalty simulation (SPEC #12)", () => {
  const raidTask = (id: string, over: Record<string, unknown> = {}): Task =>
    ({
      id,
      name: id,
      trader: "54cb50c76803fa8b248b4571",
      minPlayerLevel: 1,
      experience: 1000,
      taskRequirements: [],
      traderRequirements: [],
      objectives: [{ id: `${id}-obj`, type: "shoot" }],
      ...over,
    }) as unknown as Task;

  it("accrues rep along the plan, pulls in lagging-trader tasks, and reports loyaltyProgress", () => {
    const goalTask = raidTask("goal-task-000000000000000");
    const repTask = raidTask("rep-task-0000000000000000", {
      finishRewards: { traderStanding: [{ trader: "trader-p1", standing: 0.5 }] },
    });
    const graph = buildTaskGraph({ [goalTask.id]: goalTask, [repTask.id]: repTask });
    const syntheticCurve = new LevelCurve([
      { level: 1, exp: 0 },
      { level: 2, exp: 1_000_000 },
    ]);
    const plan = buildPlan(
      graph,
      { level: 1, xp: 0, faction: "USEC", completed: new Set(), failed: new Set(), traderRep: {} },
      new Set([goalTask.id]),
      syntheticCurve,
      {
        horizon: 3,
        loyalty: {
          targets: [
            {
              trader: "trader-p1",
              name: "Prapor",
              levelGoal: 4,
              requiredPlayerLevel: 1,
              requiredReputation: 0.4,
            },
          ],
          fence: { trader: "trader-fence", name: "Fence", reputation: 1.5, targetReputation: 3 },
        },
      },
    );

    // the rep task sits outside the goal set but gets planned while the target lags
    const planned = plan.raids.flatMap((raid) => raid.tasks);
    const rep = planned.find((task) => task.id === repTask.id);
    expect(rep).toBeDefined();
    expect(rep!.value.components.loyalty).toBeGreaterThan(0);
    expect(rep!.value.requiredFor).toContain("loyalty");

    const progress = plan.loyaltyProgress!;
    expect(progress.perTrader).toHaveLength(1);
    expect(progress.perTrader[0]).toMatchObject({ name: "Prapor", met: true });
    expect(progress.perTrader[0]!.projectedRaid).not.toBeNull();
    expect(progress.perTrader[0]!.reputation).toBeCloseTo(0.5, 2);
    // Fence is a tracked constraint, never plannable — unmet here blocks allMet
    expect(progress.fence).toMatchObject({ met: false, targetReputation: 3 });
    expect(progress.fence.guidance).toMatch(/[Ss]cav/);
    expect(progress.allMet).toBe(false);
  });

  it("stops pulling non-goal rep tasks once every loyalty target is met", () => {
    const goalTask = raidTask("goal-task-000000000000000");
    const repTask = raidTask("rep-task-0000000000000000", {
      finishRewards: { traderStanding: [{ trader: "trader-p1", standing: 0.5 }] },
    });
    const graph = buildTaskGraph({ [goalTask.id]: goalTask, [repTask.id]: repTask });
    const syntheticCurve = new LevelCurve([
      { level: 1, exp: 0 },
      { level: 2, exp: 1_000_000 },
    ]);
    const plan = buildPlan(
      graph,
      { level: 1, xp: 0, faction: "USEC", completed: new Set(), failed: new Set(), traderRep: { "trader-p1": 1 } },
      new Set([goalTask.id]),
      syntheticCurve,
      {
        horizon: 3,
        loyalty: {
          targets: [
            {
              trader: "trader-p1",
              name: "Prapor",
              levelGoal: 4,
              requiredPlayerLevel: 1,
              requiredReputation: 0.4,
            },
          ],
          fence: { trader: "trader-fence", name: "Fence", reputation: 3, targetReputation: 3 },
        },
      },
    );
    const planned = plan.raids.flatMap((raid) => raid.tasks).map((task) => task.id);
    expect(planned).not.toContain(repTask.id);
    expect(plan.loyaltyProgress!.perTrader[0]).toMatchObject({ met: true, projectedRaid: null });
    expect(plan.loyaltyProgress!.allMet).toBe(true);
  });
});

describe("availability on a fresh account", () => {
  it("surfaces starter tasks and nothing level-gated beyond 1", () => {
    const sim = freshSim();
    const avail = availableTasks(world.graph, sim);
    expect(avail.length).toBeGreaterThan(0);
    for (const id of avail) {
      expect((world.graph.tasks[id]!.minPlayerLevel ?? 0)).toBeLessThanOrEqual(1);
    }
  });
});

describe("Raid Director", () => {
  it("produces map-batched raids toward Kappa from a fresh account", () => {
    const sim = freshSim();
    const goal = resolveGoalTasks(world.graph, [{ type: "kappa" }]);
    const plan = buildPlan(world.graph, sim, goal, curve, { horizon: 10, weights: DEFAULT_WEIGHTS });

    expect(plan.raids.length).toBeGreaterThan(0);
    // batching: at least one raid bundles multiple tasks on one map
    expect(Math.max(...plan.raids.map((r) => r.tasks.length))).toBeGreaterThan(1);
    // progress: XP accrues, level climbs past 1 within the horizon
    expect(plan.reachedLevel).toBeGreaterThan(1);
    // every planned task is actually a goal task
    for (const raid of plan.raids) for (const t of raid.tasks) expect(goal.has(t.id)).toBe(true);
    for (const raid of plan.raids) {
      expect(raid.mapOpportunity.compatibleTasks).toBeGreaterThanOrEqual(raid.tasks.length);
      for (const task of raid.tasks) {
        const components = task.value.components;
        expect(task.value.total).toBeCloseTo(
          components.completion + components.experience + components.progression,
          3,
        );
        expect(task.value.effortAdjusted).toBeCloseTo(
          task.value.total / Math.max(1, task.estimatedRaids),
          2,
        );
        expect(task.value.requiredFor).toContain("goal-path");
      }
    }
    // free (no-raid) tasks were drained
    expect(plan.freeTasksCompleted.length).toBeGreaterThan(0);
    expect(plan.route.mapSequence).toEqual(plan.raids.map((raid) => raid.map));
    expect(plan.route.totalUtility).toBeCloseTo(
      plan.route.immediateUtility + plan.route.lookaheadUtility,
      3,
    );
    for (const raid of plan.raids) {
      expect(raid.routeValue.total).toBe(Number((
        raid.routeValue.immediate + raid.routeValue.lookaheadDiscount * raid.routeValue.followOn
      ).toFixed(3)));
    }
  });

  it("prefers a lower immediate raid when it opens a stronger follow-on", () => {
    const task = (
      id: string,
      map: string,
      experience: number,
      prerequisite?: string,
    ): Task => ({
      id,
      name: id,
      trader: "prapor",
      map,
      experience,
      taskRequirements: prerequisite ? [{ task: prerequisite, status: ["complete"] }] : [],
      traderRequirements: [],
      objectives: [{ id: `${id}-objective`, type: "visit", maps: [map] }],
    });
    const tasks = [
      task("woods-opener", "woods", 0),
      task("woods-payoff", "factory", 100_000, "woods-opener"),
      task("customs-now", "customs", 10_000),
    ];
    const graph = buildTaskGraph(Object.fromEntries(tasks.map((entry) => [entry.id, entry])));
    const syntheticCurve = new LevelCurve([
      { level: 1, exp: 0 },
      { level: 2, exp: 1_000_000 },
    ]);
    const plan = buildPlan(
      graph,
      { level: 1, xp: 0, faction: "USEC", completed: new Set(), failed: new Set(), traderRep: {} },
      new Set(tasks.map((entry) => entry.id)),
      syntheticCurve,
      { horizon: 1 },
    );

    expect(plan.raids[0]?.map).toBe("woods");
    expect(plan.raids[0]?.routeValue.newlyAvailableTasks).toEqual([
      { id: "woods-payoff", name: "woods-payoff", map: "factory" },
    ]);
    expect(plan.raids[0]!.routeValue.followOn).toBeGreaterThan(plan.raids[0]!.routeValue.immediate);
  });

  it("keeps objective-level map restrictions out of unrelated raids", () => {
    const sim = freshSim();
    const goal = resolveGoalTasks(world.graph, [{ type: "kappa" }]);
    const plan = buildPlan(world.graph, sim, goal, curve, { horizon: 6 });
    expect(plan.raids.length).toBeGreaterThan(0);
    for (const raid of plan.raids) {
      for (const task of raid.tasks) {
        for (const target of task.targets) {
          expect(target.maps.length === 0 || target.maps.includes(raid.map)).toBe(true);
        }
      }
    }
  });
});

describe("Foresight Guard", () => {
  it("flags exclusivity: completing an exclusive task fails its siblings", () => {
    // find any task that fails another
    const failer = [...world.graph.fails.values()].flat()[0];
    expect(failer).toBeDefined();
    const warnings = taskExclusivityWarnings(world.graph, [failer!]);
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings[0]!.fails.length).toBeGreaterThan(0);
  });

  it("emits an xp-gate stall when the projection arrives under-leveled", () => {
    const xpForLevel = (l: number): number => (l - 1) * 1000;
    const stalls = xpGateStalls({
      gatedTasks: [{ id: "collector", name: "Collector", requiredLevel: 45, critical: true }],
      projectedLevel: 42,
      projectedXp: xpForLevel(42),
      xpPerRaid: 1000,
      xpForLevel,
    });
    expect(stalls).toHaveLength(1);
    const s = stalls[0]!;
    expect(s.kind).toBe("xp-gate");
    expect(s.requiredLevel).toBe(45);
    expect(s.projectedLevel).toBe(42);
    expect(s.levelsShort).toBe(3);
    // (44000 − 41000) / 1000 XP-per-raid = 3 raids short
    expect(s.raidsShort).toBe(3);
    expect(s.severity).toBe("critical");
    expect(s.message).toContain("Collector L45 gate");
    expect(s.message).toContain("projected L42");
  });

  it("emits nothing when the projected level clears every gate", () => {
    const xpForLevel = (l: number): number => (l - 1) * 1000;
    const cleared = xpGateStalls({
      gatedTasks: [
        { id: "a", name: "Task A", requiredLevel: 20 },
        { id: "b", name: "Task B", requiredLevel: 30, critical: true },
      ],
      projectedLevel: 40,
      projectedXp: xpForLevel(40),
      xpPerRaid: 1000,
      xpForLevel,
    });
    expect(cleared).toEqual([]);
  });

  it("derives gate stalls from a plan's level trajectory (raids-short from XP/raid)", () => {
    const graph = { tasks: { collector: { kappaRequired: true } } } as unknown as TaskGraph;
    const plan = {
      raids: [{ levelBefore: 38 }, {}, {}, {}], // 4 planned raids, started at L38
      levelStalls: [{ taskId: "collector", name: "Collector", requiredLevel: 45 }],
      reachedLevel: 42,
    } as unknown as Plan;
    const curve = new LevelCurve(
      Array.from({ length: 50 }, (_, i) => ({ level: i + 1, exp: i * 1000 })),
    );
    const stalls = planXpGateStalls(graph, plan, curve);
    expect(stalls).toHaveLength(1);
    const s = stalls[0]!;
    expect(s.projectedLevel).toBe(42); // == plan.reachedLevel
    expect(s.requiredLevel).toBe(45);
    expect(s.levelsShort).toBe(3);
    // XP climbed 38→42 over 4 raids = 1000 XP/raid; 3000 XP to the gate ⇒ 3 raids
    expect(s.raidsShort).toBe(3);
    expect(s.severity).toBe("critical"); // Collector is Kappa-required
  });

  it("derives no gate stalls from a plan that clears every gate", () => {
    const graph = { tasks: {} } as unknown as TaskGraph;
    const plan = {
      raids: [{ levelBefore: 40 }, {}],
      levelStalls: [],
      reachedLevel: 50,
    } as unknown as Plan;
    const curve = new LevelCurve(
      Array.from({ length: 60 }, (_, i) => ({ level: i + 1, exp: i * 1000 })),
    );
    expect(planXpGateStalls(graph, plan, curve)).toEqual([]);
  });

  it("reports only genuine uncleared gates from the current task graph", () => {
    const sim = freshSim();
    const goal = resolveGoalTasks(world.graph, [{ type: "kappa" }]);
    const plan = buildPlan(world.graph, sim, goal, curve, { horizon: 3 });
    const stalls = planXpGateStalls(world.graph, plan, curve);

    for (const stall of stalls) {
      expect(stall.kind).toBe("xp-gate");
      expect(stall.projectedLevel).toBe(plan.reachedLevel);
      expect(stall.requiredLevel).toBeGreaterThan(stall.projectedLevel);
      expect(stall.levelsShort).toBe(stall.requiredLevel - stall.projectedLevel);
      expect(plan.levelStalls.some((entry) => entry.taskId === stall.task.id)).toBe(true);
    }
  });

  it("computes ending reachability from story decisions", () => {
    const endings = ["savior", "survivor", "fallen", "debtor"];
    const decisions = [
      { id: "ticket_kerman", options: [
        { id: "yes", effects: {} },
        { id: "no", effects: { setsOnlyEnding: "survivor" } },
      ] },
      { id: "ticket_evidence", options: [
        { id: "yes", effects: { setsOnlyEnding: "savior" } },
        { id: "no", effects: { locksEndings: ["savior"] } },
      ] },
    ];
    expect(endingReachability(endings, decisions, { ticket_kerman: "no" }).forced).toBe("survivor");
    expect(endingReachability(endings, decisions, { ticket_evidence: "no" }).possible).not.toContain("savior");
    expect(endingReachability(endings, decisions, {}).possible).toHaveLength(4);
  });
});
