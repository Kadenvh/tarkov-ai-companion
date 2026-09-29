import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadMarket, loadWorld } from "@tac/data-core";
import { closeApps, tempDir, testApp } from "./helpers.js";

describe("planning routes (CONTRACTS §5.2)", () => {
  afterEach(closeApps);

  it("GET /api/goals defaults to kappa with default weights", async () => {
    const app = await testApp();
    const body = (await app.inject({ method: "GET", url: "/api/goals" })).json();
    expect(body.goals).toEqual([{ type: "kappa" }]);
    expect(body.weights).toMatchObject({ task: 1 });
    expect(body.isDefault).toBe(true);
    expect(body.catalog.endings).toHaveLength(4);
    expect(body.catalog.prestige.maxLevel).toBe(6);
    expect(body.receipt).toMatchObject({ ready: true, tasks: { completed: 0 } });
  });

  it("persists ending and prestige targets only after canonical compilation succeeds", async () => {
    const app = await testApp();
    const goals = [
      { type: "ending", endingId: "savior" },
      { type: "prestige", level: 1 },
    ];
    const response = await app.inject({ method: "POST", url: "/api/goals", payload: { goals } });
    expect(response.statusCode).toBe(200);
    expect(response.json().receipt).toMatchObject({ ready: true });
    expect(response.json().receipt.story.total).toBeGreaterThan(0);
    expect(response.json().receipt.story.conditional).toBeGreaterThan(0);
    expect(response.json().receipt.nextStoryTargets.length).toBeGreaterThan(0);
    expect((await app.inject({ method: "GET", url: "/api/goals" })).json().goals).toEqual(goals);
  });

  it("refuses a PvE prestige target whose canonical task references do not resolve", async () => {
    const dataDir = tempDir();
    writeFileSync(join(dataDir, "config.json"), JSON.stringify({
      profiles: [{ key: "main-pve", label: "Main (PvE)", gameMode: "pve" }],
      activeProfile: "main-pve",
    }));
    const world = loadWorld("pve");
    const market = loadMarket("pve");
    const app = await testApp({
      dataDir,
      world,
      market,
      loadWorldFn: () => world,
      loadMarketFn: () => market,
    });
    const response = await app.inject({
      method: "POST",
      url: "/api/goals",
      payload: { goals: [{ type: "prestige", level: 6 }] },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().receipt.ready).toBe(false);
    expect(response.json().receipt.blockers).toEqual(
      expect.arrayContaining([expect.stringMatching(/Prestige task .* absent from the task graph/)]),
    );
    expect((await app.inject({ method: "GET", url: "/api/goals" })).json().goals)
      .toEqual([{ type: "kappa" }]);
  });

  it("POST /api/goals persists goals + weights; GET reflects them", async () => {
    const app = await testApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/goals",
      payload: {
        goals: [{ type: "level", level: 30 }, { type: "lightkeeper" }],
        weights: { task: 2, xp: 0.5, criticality: 0.1 },
      },
    });
    expect(res.statusCode).toBe(200);
    const body = (await app.inject({ method: "GET", url: "/api/goals" })).json();
    expect(body.goals).toEqual([{ type: "level", level: 30 }, { type: "lightkeeper" }]);
    // loyalty was added in SPEC #12; omitted on write → schema default fills it
    expect(body.weights).toEqual({ task: 2, xp: 0.5, criticality: 0.1, loyalty: 0.5 });
    expect(body.isDefault).toBe(false);
  });

  it("POST /api/weights applies weights alone (no goals) and GET reflects them", async () => {
    const app = await testApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/weights",
      payload: { weights: { task: 1.3, xp: 0.2, criticality: 0.1 } },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, weights: { task: 1.3 } });
    // Goals are untouched — still the default — while weights now reflect the apply.
    const goals = (await app.inject({ method: "GET", url: "/api/goals" })).json();
    expect(goals.goals).toEqual([{ type: "kappa" }]);
    expect(goals.weights).toEqual({ task: 1.3, xp: 0.2, criticality: 0.1, loyalty: 0.5 });
  });

  it("POST /api/weights 400s on a malformed body", async () => {
    const app = await testApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/weights",
      payload: { weights: { task: "lots" } },
    });
    expect(res.statusCode).toBe(400);
  });

  it("POST /api/goals 400s on an unknown goal type", async () => {
    const app = await testApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/goals",
      payload: { goals: [{ type: "world-domination" }] },
    });
    expect(res.statusCode).toBe(400);
  });

  it("GET /api/plan builds a hashed plan with per-raid foresight in < 2 s (M3.2)", async () => {
    const app = await testApp();
    const body = (await app.inject({ method: "GET", url: "/api/plan?horizon=3" })).json();
    expect(body.horizon).toBe(3);
    expect(body.plan.raids.length).toBeLessThanOrEqual(3);
    expect(body.plan.raids.length).toBeGreaterThan(0);
    expect(body.plan.route.mapSequence).toEqual(body.plan.raids.map((raid: { map: string }) => raid.map));
    expect(body.plan.route.totalUtility).toBeCloseTo(
      body.plan.route.immediateUtility + body.plan.route.lookaheadUtility,
      3,
    );
    expect(body.hash).toMatch(/^[0-9a-f]{16}$/);
    expect(body.buildMs).toBeLessThan(2000);
    // default goal is kappa → the SPEC #12 loyalty receipt rides along
    expect(body.plan.loyaltyProgress).toBeDefined();
    expect(body.plan.loyaltyProgress.perTrader).toHaveLength(7);
    expect(body.plan.loyaltyProgress.fence).toMatchObject({ name: "Fence", targetReputation: 3 });
    expect(body.goalReceipt).toMatchObject({ ready: true });
    expect(body.goalReceipt.tasks.total).toBe(body.plan.goalTaskCount);
    for (const target of body.plan.loyaltyProgress.perTrader) {
      expect(target.targetReputation).toBeGreaterThan(0);
      expect(typeof target.met).toBe("boolean");
    }
    // foresight is index-aligned with the planned raids
    expect(body.foresight).toHaveLength(body.plan.raids.length);
    expect(body.foresight[0]).toMatchObject({ raidIndex: body.plan.raids[0].index });
    const raid = body.plan.raids[0];
    expect(raid).toHaveProperty("map");
    expect(raid).toHaveProperty("levelBefore");
    expect(raid).toHaveProperty("levelAfter");
    expect(raid.tasks.length).toBeGreaterThan(0);
    // every raid map id resolves to a display name (consumers never show raw ids)
    expect(body.mapNames).toBeDefined();
    for (const r of body.plan.raids) {
      expect(typeof body.mapNames[r.map]).toBe("string");
      expect(body.mapNames[r.map]).not.toMatch(/^[0-9a-f]{24}$/);
      expect(Array.isArray(r.alternatives)).toBe(true);
      expect(r.routeValue.total).toBe(Number((
        r.routeValue.immediate + r.routeValue.lookaheadDiscount * r.routeValue.followOn
      ).toFixed(3)));
      for (const alternative of r.alternatives) {
        expect(typeof body.mapNames[alternative.map]).toBe("string");
        expect(alternative).toHaveProperty("scoreDeltaPct");
        expect(alternative).toHaveProperty("estimatedRaids");
      }
    }
    expect(body.mission).toMatchObject({
      calibrationEnabled: false,
      minimumSamples: 3,
      evidence: {
        capturedPlanRaids: 0,
        plannedRaids: 0,
        reviewedPlannedRaids: 0,
        reviewCoverage: 0,
        planHitRate: null,
        objectiveHitRate: null,
        lowConfidence: true,
        tasks: {},
        history: [],
        bottlenecks: [],
      },
    });
  });

  it("keeps observed-effort calibration explicit and reversible", async () => {
    const app = await testApp();
    const before = (await app.inject({ method: "GET", url: "/api/mission" })).json();
    expect(before).toMatchObject({ calibrationEnabled: false, minimumSamples: 3 });
    expect(before.evidence).toMatchObject({
      capturedPlanRaids: 0,
      plannedRaids: 0,
      reviewedPlannedRaids: 0,
      reviewCoverage: 0,
      objectiveOpportunities: 0,
      objectiveAdvances: 0,
      objectiveHitRate: null,
      averageAdvancesPerReviewedRaid: null,
      lowConfidence: true,
      history: [],
      bottlenecks: [],
    });

    const enabled = await app.inject({
      method: "POST",
      url: "/api/mission/calibration",
      payload: { enabled: true },
    });
    expect(enabled.statusCode).toBe(200);
    expect(enabled.json()).toMatchObject({ ok: true, calibrationEnabled: true });
    expect((await app.inject({ method: "GET", url: "/api/mission" })).json().calibrationEnabled).toBe(true);

    const disabled = await app.inject({
      method: "POST",
      url: "/api/mission/calibration",
      payload: { enabled: false },
    });
    expect(disabled.json()).toMatchObject({ ok: true, calibrationEnabled: false });
  });

  it("switches planning and task inspection to the isolated Seasonal world", async () => {
    const dataDir = tempDir();
    writeFileSync(
      join(dataDir, "config.json"),
      JSON.stringify({
        profiles: [
          { key: "main-regular", label: "Main (PvP)", gameMode: "regular" },
          { key: "main-pvp-season", label: "Seasonal (KORD)", gameMode: "pvp-season" },
        ],
        activeProfile: "main-regular",
      }),
    );
    const app = await testApp({ dataDir });

    // planning is active on the regular profile
    expect((await app.inject({ method: "GET", url: "/api/plan" })).statusCode).toBe(200);

    const selected = await app.inject({
      method: "POST",
      url: "/api/profiles/select",
      payload: { profileKey: "main-pvp-season" },
    });
    expect(selected.statusCode).toBe(200);
    expect(selected.json()).toMatchObject({ ok: true, gameMode: "pvp-season" });

    const health = (await app.inject({ method: "GET", url: "/api/health" })).json();
    expect(health.gameMode).toBe("pvp-season");
    expect(health.planning).toBe("active");

    for (const url of ["/api/goals", "/api/plan", "/api/quartermaster", "/api/foresight", "/api/mission"]) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode, url).toBe(200);
    }

    const tasks = await app.inject({ method: "GET", url: "/api/graph/tasks" });
    expect(tasks.statusCode).toBe(200);
    expect(tasks.json().knowledge).toMatchObject({
      sessionPlane: "pvp-season",
      worldMode: "pvp-season",
      scopeWarning: null,
    });

    // raid capture endpoints stay live on the seasonal profile
    expect((await app.inject({ method: "GET", url: "/api/insights/raids" })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/ledger" })).statusCode).toBe(200);

    // and switching back restores planning
    await app.inject({ method: "POST", url: "/api/profiles/select", payload: { profileKey: "main-regular" } });
    expect((await app.inject({ method: "GET", url: "/api/plan" })).statusCode).toBe(200);
  });

  it("GET /api/plan clamps a garbage horizon to the default", async () => {
    const app = await testApp();
    const body = (await app.inject({ method: "GET", url: "/api/plan?horizon=banana" })).json();
    expect(body.horizon).toBe(10);
  });

  it("GET /api/quartermaster returns an AcquisitionPlan (CONTRACTS §7)", async () => {
    const app = await testApp();
    const body = (await app.inject({ method: "GET", url: "/api/quartermaster?raids=2" })).json();
    expect(body.raids).toBeLessThanOrEqual(2);
    expect(Array.isArray(body.items)).toBe(true);
    expect(typeof body.totalRubles).toBe("number");
    expect(Array.isArray(body.craftSchedule)).toBe(true);
    expect(body.economy).toMatchObject({ budgetRubles: null, maxLossRubles: null });
    if (body.items.length > 0) {
      const item = body.items[0];
      expect(item).toHaveProperty("itemId");
      expect(item).toHaveProperty("count");
      expect(item).toHaveProperty("fir");
      expect(item).toHaveProperty("reusable");
      expect(item).toHaveProperty("ownedCount");
      expect(item).toHaveProperty("shortage");
      expect(item.route).toHaveProperty("kind");
      expect(Array.isArray(item.reasons)).toBe(true);
    }
  });

  it("persists a validated, profile-scoped preparation profile and applies it", async () => {
    const app = await testApp();
    const before = (await app.inject({ method: "GET", url: "/api/preparation" })).json();
    expect(before).toEqual({
      schemaVersion: 1,
      budgetRubles: null,
      maxLossRubles: null,
      owned: {},
      ready: [],
      updatedAt: null,
    });

    const saved = await app.inject({
      method: "PUT",
      url: "/api/preparation",
      payload: {
        budgetRubles: 250_000,
        maxLossRubles: 75_000,
        owned: { item: { total: 3, fir: 1 } },
        ready: ["item:normal", "item:normal"],
      },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      schemaVersion: 1,
      budgetRubles: 250_000,
      maxLossRubles: 75_000,
      owned: { item: { total: 3, fir: 1 } },
      ready: ["item:normal"],
    });
    expect(saved.json().updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const quartermaster = (await app.inject({ method: "GET", url: "/api/quartermaster" })).json();
    expect(quartermaster.economy).toMatchObject({ budgetRubles: 250_000, maxLossRubles: 75_000 });
  });

  it("rejects impossible FIR ownership and preserves the last valid profile", async () => {
    const app = await testApp();
    const rejected = await app.inject({
      method: "PUT",
      url: "/api/preparation",
      payload: {
        budgetRubles: null,
        maxLossRubles: null,
        owned: { item: { total: 1, fir: 2 } },
        ready: [],
      },
    });
    expect(rejected.statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/api/preparation" })).json().owned).toEqual({});
  });

  it("GET /api/foresight reports pending warnings + story reachability for current goals", async () => {
    const app = await testApp();
    const body = (await app.inject({ method: "GET", url: "/api/foresight" })).json();
    expect(body.goals).toEqual([{ type: "kappa" }]);
    expect(body.pendingGoalTasks).toBeGreaterThan(0);
    expect(Array.isArray(body.warnings)).toBe(true);
    expect(body.story.endings.possible).toHaveLength(4);
    expect(Array.isArray(body.story.pendingDecisions)).toBe(true);
  });
});
