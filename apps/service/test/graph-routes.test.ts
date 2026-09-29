import { afterEach, describe, expect, it } from "vitest";
import { closeApps, testApp } from "./helpers.js";

describe("task graph routes", () => {
  afterEach(closeApps);

  it("returns the complete dependency graph with player and goal state", async () => {
    const app = await testApp();
    const task = Object.values(app.tac.world().graph.tasks).find((candidate) => candidate.objectives.length > 0)!;
    app.tac.store.applyQuestEvent({ taskId: task.id, status: "started", ts: "2026-08-17T01:00:00Z" });

    const response = await app.inject({ method: "GET", url: "/api/graph/tasks" });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.nodes).toHaveLength(Object.keys(app.tac.world().graph.tasks).length);
    expect(body.edges.length).toBeGreaterThan(500);
    expect(body.nodes.find((node: { id: string }) => node.id === task.id)).toMatchObject({
      status: "started",
      statusSource: "eft-log",
    });
    expect(body.nodes.some((node: { goalPath: boolean }) => node.goalPath)).toBe(true);
    expect(body.summary.started).toBe(1);
    expect(body.knowledge).toMatchObject({ snapshotVersion: app.tac.world().ref.version });
    expect(body.progression).toHaveProperty("configured");
    expect(body.progression).toMatchObject({ apiAvailable: true, apiUnavailableReason: null });
    expect(body).toHaveProperty("lastLogSyncAt");
  });

  it("supports task search and expandable task details", async () => {
    const app = await testApp();
    const task = Object.values(app.tac.world().graph.tasks).find((candidate) => candidate.name.length > 5)!;
    const query = encodeURIComponent(task.name.slice(0, 6));
    const search = (await app.inject({ method: "GET", url: `/api/graph/tasks?q=${query}` })).json();
    expect(search.tasks).toEqual(expect.arrayContaining([expect.objectContaining({ id: task.id })]));

    const detail = (await app.inject({ method: "GET", url: `/api/graph/tasks/${task.id}` })).json();
    expect(detail).toMatchObject({ id: task.id, name: task.name });
    expect(detail.objectives).toHaveLength(task.objectives.length);
    expect(detail.objectives.every((objective: { description: string }) => !/^[0-9a-f]{24}$/i.test(objective.description))).toBe(true);
    expect(Array.isArray(detail.requirements)).toBe(true);
    expect(Array.isArray(detail.unlocks)).toBe(true);
    expect(Array.isArray(detail.fails)).toBe(true);
    expect(Array.isArray(detail.failedBy)).toBe(true);
  });

  it("does not claim a trader-gated task is available without matching trader state", async () => {
    const app = await testApp({
      config: {
        profiles: [{ key: "main-pvp-season", label: "PvP Seasonal", gameMode: "pvp-season" }],
        activeProfile: "main-pvp-season",
      },
    });
    const task = app.tac.world().graph.tasks["59ca264786f77445a80ed044"]!;
    for (const requirement of task.taskRequirements) {
      app.tac.store.applyQuestEvent({ taskId: requirement.task, status: "completed", ts: "2026-08-31T01:00:00Z" });
    }
    app.tac.store.setLevel(Math.max(50, task.minPlayerLevel ?? 1));

    const withoutTrader = (await app.inject({ method: "GET", url: "/api/graph/tasks" })).json();
    expect(withoutTrader.nodes.find((node: { id: string }) => node.id === task.id).status).toBe("unverified");

    const traderId = task.traderRequirements[0]!.trader!;
    app.tac.store.setTraderState(traderId, { level: 3, rep: 1 });
    const gated = (await app.inject({ method: "GET", url: "/api/graph/tasks" })).json();
    expect(gated.nodes.find((node: { id: string }) => node.id === task.id).status).toBe("blocked");

    app.tac.store.setTraderState(traderId, { level: 4, rep: 1 });
    const ready = (await app.inject({ method: "GET", url: "/api/graph/tasks" })).json();
    expect(ready.nodes.find((node: { id: string }) => node.id === task.id).status).toBe("available");
  });

  it("uses the isolated Seasonal world with Seasonal API progress", async () => {
    const app = await testApp({
      config: {
        profiles: [{ key: "main-pvp-season", label: "PvP Seasonal", gameMode: "pvp-season" }],
        activeProfile: "main-pvp-season",
        tarkovTrackerToken: "configured-but-not-mode-safe",
      },
    });

    const body = (await app.inject({ method: "GET", url: "/api/graph/tasks" })).json();
    expect(body.progression).toMatchObject({
      apiAvailable: true,
      configured: false,
      apiUnavailableReason: null,
    });
    expect(body.knowledge).toMatchObject({
      sessionPlane: "pvp-season",
      worldMode: "pvp-season",
      scopeWarning: null,
    });
    expect(body.nodes.length).toBeGreaterThan(0);
  });

  it("groups incomplete objectives by every applicable raid map", async () => {
    const app = await testApp();
    const response = await app.inject({ method: "GET", url: "/api/preparation/maps" });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { maps: Array<{ name: string; objectives: Array<{ objectiveId: string }> }> };
    expect(body.maps.map((map) => map.name)).toEqual([
      "Shoreline", "Icebreaker", "The Labyrinth", "The Lab", "Customs", "Factory",
      "Reserve", "Lighthouse", "Interchange", "Woods", "Ground Zero", "Streets of Tarkov",
    ]);
    expect(body.maps.flatMap((map) => map.objectives)).toHaveLength(0);

    const task = Object.values(app.tac.world().graph.tasks).find((candidate) => candidate.name === "Thirsty - Delivery")!;
    app.tac.store.applyQuestEvent({ taskId: task.id, status: "started", ts: "2026-08-21T12:00:00Z" });
    const active = (await app.inject({ method: "GET", url: "/api/preparation/maps" })).json() as {
      scope: { activeTasks: number };
      maps: Array<{ name: string; objectives: Array<{ objectiveId: string; status: string; target: number }> }>;
    };
    expect(active.scope.activeTasks).toBe(1);
    expect(active.maps.flatMap((map) => map.objectives).length).toBeGreaterThan(0);
    expect(active.maps.flatMap((map) => map.objectives).every((objective) => objective.status === "started")).toBe(true);
    expect(active.maps.flatMap((map) => map.objectives).every((objective) => objective.target >= 1)).toBe(true);
  });

  it("adds the current map-backed Storyline step from manual progress", async () => {
    const app = await testApp();
    const chapter = app.tac.world().story.chapters.find((candidate) => candidate.id === "blue-fire")!;
    const target = chapter.stages.find((stage) => stage.name === "Locate the Rus Post car")!;
    const stages = Object.fromEntries(chapter.stages
      .slice(0, chapter.stages.indexOf(target))
      .map((stage) => [stage.id, true]));
    app.tac.store.setMeta("storyProgress", JSON.stringify({ stages, decisions: {} }), "test");

    const body = (await app.inject({ method: "GET", url: "/api/preparation/maps" })).json() as {
      scope: { activeStorySteps: number };
      maps: Array<{ name: string; objectives: Array<{ source: string; objectiveId: string; hint: string | null }> }>;
    };
    const streets = body.maps.find((map) => map.name === "Streets of Tarkov")!;
    expect(body.scope.activeStorySteps).toBeGreaterThan(0);
    expect(streets.objectives).toEqual(expect.arrayContaining([expect.objectContaining({
      source: "storyline",
      objectiveId: target.id,
      hint: expect.stringMatching(/back-right wheel/i),
    })]));
  });
});
