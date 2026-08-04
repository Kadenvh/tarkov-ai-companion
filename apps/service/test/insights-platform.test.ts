import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { RaidDraft } from "@tac/state-engine";
import type { FastifyInstance } from "fastify";
import { closeApps, tempDir, testApp } from "./helpers.js";

function seedRaid(app: FastifyInstance, overrides: Partial<RaidDraft> = {}): void {
  const draft: RaidDraft = {
    sid: `sid-${Math.random().toString(16).slice(2)}`,
    map: "bigmap",
    mode: "regular",
    shortId: null,
    queuedAt: "2026-07-10T20:00:00.000",
    startedAt: "2026-07-10T20:03:00.000",
    endedAt: "2026-07-10T20:33:00.000",
    queueSec: 180,
    durationSec: 1800,
    outcome: "survived",
    endInferred: false,
    ...overrides,
  };
  app.tac.store.recordRaid(draft);
}

describe("insights routes (M7) + platform extensions", () => {
  afterEach(closeApps);

  it("GET /api/insights/raids aggregates survival + rhythm from the profile DB", async () => {
    const app = await testApp();
    seedRaid(app);
    seedRaid(app, { outcome: "died", startedAt: "2026-07-10T21:00:00.000", endedAt: "2026-07-10T21:20:00.000" });
    const body = (await app.inject({ method: "GET", url: "/api/insights/raids" })).json();
    expect(body.survivalByMap).toHaveLength(1);
    expect(body.survivalByMap[0]).toMatchObject({ map: "bigmap", n: 2 });
    expect(body.queues).toHaveProperty("byMap");
    expect(body.rhythm.summary.totalRaids).toBe(2);
  });

  it("GET /api/insights/economy reports flea income + net-worth estimate", async () => {
    const app = await testApp();
    app.tac.store.recordFleaSale({ itemId: "GP coin", amount: 25000, ts: "2026-07-10T20:10:00.000" }, false);
    app.tac.store.recordFleaSale({ itemId: "GP coin", amount: 25000, ts: "2026-07-11T20:10:00.000" }, false);
    const body = (await app.inject({ method: "GET", url: "/api/insights/economy" })).json();
    expect(body.daily.totalIncome).toBe(50000);
    expect(body.daily.points).toHaveLength(2);
    expect(body.weekly.bucket).toBe("weekly");
    expect(body.netWorth.isEstimate).toBe(true);
    expect(body.netWorth.caveats.length).toBeGreaterThan(0);
  });

  it("GET /api/insights/fingerprint exposes features with explanations (M7.3)", async () => {
    const app = await testApp();
    seedRaid(app);
    const body = (await app.inject({ method: "GET", url: "/api/insights/fingerprint" })).json();
    expect(Object.keys(body.features).length).toBeGreaterThan(0);
    expect(Object.keys(body.explanations)).toEqual(Object.keys(body.features));
    expect(body.sampleSizes.raids).toBe(1);
  });

  it("GET /api/insights/networth returns a trajectory and a goal ETA (M7.4)", async () => {
    const app = await testApp();
    app.tac.store.recordFleaSale({ itemId: "GP coin", amount: 10_000, ts: "2026-07-01T20:00:00.000" }, false);
    app.tac.store.recordFleaSale({ itemId: "GP coin", amount: 50_000, ts: "2026-07-06T20:00:00.000" }, false);
    const withGoal = (await app.inject({ method: "GET", url: "/api/insights/networth?goal=rubles:100000" })).json();
    expect(withGoal.currentEstimate).toBe(60_000);
    expect(withGoal.series.length).toBeGreaterThan(0);
    expect(withGoal.goal.kind).toBe("rubles");
    expect(withGoal.goal.remaining).toBe(40_000);
    expect(withGoal.goal.etaDays).toBeGreaterThan(0);
    // No / bad goal query -> trajectory only, goal null, no crash.
    const noGoal = (await app.inject({ method: "GET", url: "/api/insights/networth" })).json();
    expect(noGoal.goal).toBeNull();
    const badGoal = (await app.inject({ method: "GET", url: "/api/insights/networth?goal=bananas" })).json();
    expect(badGoal.goal).toBeNull();
  });

  it("GET /api/insights/attribution flags a survival shift around a config change (M6.3)", async () => {
    const app = await testApp();
    const store = app.tac.store;
    store.insertConnectorReading({ connectorId: "eft-config", capability: "graphics", capturedAt: "2026-07-01T10:00:00.000", settingsHash: "A", data: {} });
    store.insertConnectorReading({ connectorId: "eft-config", capability: "graphics", capturedAt: "2026-07-04T10:00:00.000", settingsHash: "B", data: {} });
    const seed = (day: string, outcome: "survived" | "died", n: number): void => {
      seedRaid(app, {
        map: "streets",
        outcome,
        startedAt: `${day}T20:${String(n).padStart(2, "0")}:00.000`,
        endedAt: `${day}T20:${String(n + 20).padStart(2, "0")}:00.000`,
      });
    };
    for (let i = 0; i < 5; i++) seed("2026-07-02", "survived", i);
    seed("2026-07-02", "died", 5);
    for (let i = 0; i < 5; i++) seed("2026-07-05", "died", i);
    seed("2026-07-05", "survived", 5);

    const body = (await app.inject({ method: "GET", url: "/api/insights/attribution" })).json();
    expect(body.changes).toHaveLength(1);
    const finding = body.findings.find((f: { metric: string; scope: string }) => f.metric === "survival" && f.scope === "streets");
    expect(finding).toBeDefined();
    expect(finding.direction).toBe("down");
    expect(finding.label).toContain("Survival on streets");
  });

  it("GET /api/insights/highlights builds per-raid marker timelines (M7.5)", async () => {
    const app = await testApp();
    seedRaid(app, {
      map: "customs",
      outcome: "died",
      startedAt: "2026-07-01T20:00:00.000",
      endedAt: "2026-07-01T20:30:00.000",
      durationSec: 1800,
    });
    app.tac.store.applyQuestEvent({ taskId: "t1", status: "completed", ts: "2026-07-01T20:14:00.000" }, "live", false);

    const list = (await app.inject({ method: "GET", url: "/api/insights/highlights" })).json();
    expect(list.raids).toHaveLength(1);
    const first = list.raids[0];
    expect(first.markers[0]).toMatchObject({ kind: "raid-start", tOffsetSec: 0 });
    expect(first.markers.at(-1)).toMatchObject({ kind: "raid-end", tOffsetSec: 1800 });

    const one = (await app.inject({ method: "GET", url: `/api/insights/highlights?raidId=${first.raidId}` })).json();
    expect(one.raid.raidId).toBe(first.raidId);
    // Unknown raid id degrades to null, not a crash.
    const missing = (await app.inject({ method: "GET", url: "/api/insights/highlights?raidId=99999" })).json();
    expect(missing.raid).toBeNull();
  });

  it("POST /api/insights/raids/:raidId/outcome records a manual outcome", async () => {
    const app = await testApp();
    seedRaid(app, { outcome: "unknown" });
    const raidId = (await app.inject({ method: "GET", url: "/api/insights/highlights?limit=1" })).json().raids[0].raidId;
    const res = await app.inject({
      method: "POST",
      url: `/api/insights/raids/${raidId}/outcome`,
      payload: { outcome: "survived" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().raid).toMatchObject({ id: raidId, outcome: "survived" });
  });

  it("records live raid pulses and rejects scoring between raids", async () => {
    const app = await testApp();
    const inactive = await app.inject({ method: "POST", url: "/api/raid/pulse", payload: { score: 3 } });
    expect(inactive.statusCode).toBe(409);

    app.tac.store.events.emit("raid.started", {
      sid: "pulse-session",
      map: "woods",
      mode: "regular",
      ts: new Date(Date.now() - 90_000).toISOString(),
    });
    const first = await app.inject({ method: "POST", url: "/api/raid/pulse", payload: { score: 2 } });
    const second = await app.inject({ method: "POST", url: "/api/raid/pulse", payload: { score: 5 } });
    expect(first.statusCode).toBe(200);
    expect(second.json().samples.map((sample: { score: number }) => sample.score)).toEqual([2, 5]);
    expect(second.json().sample.elapsedSec).toBeGreaterThanOrEqual(89);

    const current = (await app.inject({ method: "GET", url: "/api/raid/pulse" })).json();
    expect(current).toMatchObject({ active: true });
    expect(current.samples).toHaveLength(2);

    seedRaid(app, { sid: "pulse-session" });
    const raidId = (await app.inject({ method: "GET", url: "/api/ledger" })).json().observations[0].id;
    const linked = app.tac.store.db
      .prepare("SELECT COUNT(*) n FROM raid_pulses WHERE raid_id = ?")
      .get(raidId) as { n: number };
    expect(linked.n).toBe(2);
  });

  it("GET /api/ledger joins automatic evidence and reports capture coverage", async () => {
    const app = await testApp();
    seedRaid(app, { outcome: "unknown" });
    const raidId = (await app.inject({ method: "GET", url: "/api/insights/highlights?limit=1" })).json().raids[0].raidId;
    app.tac.store.db.prepare(
      "INSERT INTO positions (raid_id, map, x, y, z, filename, ts) VALUES (?, ?, 1, 2, 3, ?, ?)",
    ).run(raidId, "bigmap", "capture.png", "2026-07-10T20:10:00.000");

    const body = (await app.inject({ method: "GET", url: "/api/ledger" })).json();
    expect(body.schemaVersion).toBe(1);
    expect(body.coverage).toMatchObject({ raids: 1, decidedOutcomes: 0, withPositions: 1 });
    expect(body.observations[0]).toMatchObject({
      id: raidId,
      schemaVersion: 1,
      evidence: { positions: 1 },
      annotation: null,
    });
  });

  it("PUT /api/ledger/:raidId/annotation stores durable manual evidence", async () => {
    const app = await testApp();
    seedRaid(app);
    const raidId = (await app.inject({ method: "GET", url: "/api/ledger" })).json().observations[0].id;
    const res = await app.inject({
      method: "PUT",
      url: `/api/ledger/${raidId}/annotation`,
      payload: {
        raidXp: 7200,
        notes: "Clean route through dorms",
        tags: ["solo", "task"],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().observation.annotation).toMatchObject({
      raidXp: 7200,
      tags: ["solo", "task"],
    });
    expect(res.json().coverage).toMatchObject({ annotated: 1, annotationCoverage: 1 });
  });

  it("PUT /api/ledger/:raidId/review atomically stores outcome and coaching evidence", async () => {
    const app = await testApp();
    seedRaid(app, { outcome: "unknown" });
    const raidId = (await app.inject({ method: "GET", url: "/api/ledger" })).json().observations[0].id;
    const res = await app.inject({
      method: "PUT",
      url: `/api/ledger/${raidId}/review`,
      payload: {
        outcome: "died",
        durationSec: 930,
        raidXp: 3100,
        notes: "Rotate earlier next time",
        tags: ["solo", "night"],
        objectivesAdvanced: ["objective-1"],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().observation).toMatchObject({
      id: raidId,
      outcome: "died",
      annotation: {
        objectivesAdvanced: ["objective-1"],
        raidXp: 3100,
      },
    });
    expect(res.json().coverage).toMatchObject({ decidedOutcomes: 1, annotated: 1, reviewBacklog: 0 });
  });

  it("GET /api/metrics counts requests in-session and persists lifetime totals (M5.6)", async () => {
    const app = await testApp();
    await app.inject({ method: "GET", url: "/api/health" });
    await app.inject({ method: "GET", url: "/api/health" });
    const body = (await app.inject({ method: "GET", url: "/api/metrics" })).json();
    expect(body.session.requests).toBeGreaterThanOrEqual(3);
    expect(body.session.requestsByRoute["/api/health"]).toBe(2);
    expect(body.session.wsClients).toBe(0);
    expect(body.lifetime.requests).toBeGreaterThanOrEqual(3);
    // lifetime totals survive a flush into meta
    app.tac.metrics.persist();
    expect(app.tac.store.getMeta("metrics")).toContain("requests");
  });

  it("POST /api/notify broadcasts a WS notice (agent M4.4 path)", async () => {
    const app = await testApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/notify",
      payload: { title: "Briefing ready", body: "Next raid: Customs" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, clients: 0 });
    const bad = await app.inject({ method: "POST", url: "/api/notify", payload: {} });
    expect(bad.statusCode).toBe(400);
  });

  it("POST /api/state/backfill runs against an injected logs dir and returns counts", async () => {
    const logsDir = tempDir("tac-logs-");
    mkdirSync(join(logsDir, "not-a-session"), { recursive: true });
    const app = await testApp({ logsDir });
    const res = await app.inject({ method: "POST", url: "/api/state/backfill", payload: {} });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ok).toBe(true);
    expect(body.logsDir).toBe(logsDir);
    expect(body.sessionsScanned).toBe(0);
    // explicit body override wins over the runtime's logs dir
    const other = tempDir("tac-logs2-");
    const res2 = await app.inject({ method: "POST", url: "/api/state/backfill", payload: { logsDir: other } });
    expect(res2.json().logsDir).toBe(other);
  });
});
