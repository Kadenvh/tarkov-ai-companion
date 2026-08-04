import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db.js";
import { annotateRaid, saveRaidPlanSnapshot } from "../src/ledger.js";
import { missionEvidence } from "../src/mission.js";

describe("mission evidence", () => {
  it("counts only reviewed planned raids and preserves objective/map attempts", () => {
    const db = openDatabase(":memory:");
    const insert = db.prepare(
      "INSERT INTO raids (map, started_at, ended_at) VALUES (?, ?, ?)",
    );
    const reviewedId = Number(insert.run("Woods", "2026-08-01T01:00:00Z", "2026-08-01T01:20:00Z").lastInsertRowid);
    const pendingId = Number(insert.run("Woods", "2026-08-01T02:00:00Z", "2026-08-01T02:20:00Z").lastInsertRowid);
    for (const raidId of [reviewedId, pendingId]) {
      saveRaidPlanSnapshot(db, raidId, {
        hash: "plan",
        capturedAt: "2026-08-01T00:00:00Z",
        map: "Woods",
        tasks: [{
          taskId: "task",
          name: "Task",
          targets: [
            { objectiveId: "advanced", description: "Advance", current: 0, target: 1 },
            { objectiveId: "missed", description: "Miss", current: 0, target: 1 },
          ],
        }],
      });
    }
    annotateRaid(db, reviewedId, {
      raidXp: 5000, notes: null, tags: [], objectivesAdvanced: ["advanced"],
    });
    annotateRaid(db, pendingId, {
      raidXp: null, notes: null, tags: [], objectivesAdvanced: [],
    });

    const evidence = missionEvidence(db, (map) => `Resolved ${map}`);
    expect(evidence).toMatchObject({
      capturedPlanRaids: 2,
      reviewedPlannedRaids: 2,
      plannedRaids: 2,
      reviewCoverage: 1,
      planHits: 1,
      planHitRate: 0.5,
      objectiveOpportunities: 4,
      objectiveAdvances: 1,
      objectiveHitRate: 0.25,
      averageAdvancesPerReviewedRaid: 0.5,
      lowConfidence: true,
    });
    expect(evidence.objectives.advanced).toMatchObject({ attempts: 2, advances: 1 });
    expect(evidence.objectives.missed).toMatchObject({ attempts: 2, advances: 0 });
    expect(evidence.maps.Woods).toMatchObject({ attempts: 2, advances: 1 });
    expect(evidence.tasks.task).toMatchObject({ attempts: 2, advances: 1 });
    expect(evidence.history).toContainEqual(expect.objectContaining({
      raidId: reviewedId,
      expectedObjectives: 2,
      objectivesAdvanced: 1,
      hit: true,
    }));
    expect(evidence.bottlenecks).toContainEqual(expect.objectContaining({
      kind: "map",
      id: "Woods",
      name: "Resolved Woods",
    }));
    db.close();
  });

  it("excludes unreviewed raids and non-objective plans from accuracy denominators", () => {
    const db = openDatabase(":memory:");
    const insert = db.prepare("INSERT INTO raids (map, started_at, ended_at) VALUES (?, ?, ?)");
    const emptyId = Number(insert.run("Factory", "2026-08-01T01:00:00Z", "2026-08-01T01:10:00Z").lastInsertRowid);
    const plannedId = Number(insert.run("Factory", "2026-08-01T02:00:00Z", "2026-08-01T02:10:00Z").lastInsertRowid);
    saveRaidPlanSnapshot(db, emptyId, {
      hash: "empty", capturedAt: "2026-08-01T01:00:00Z", map: "Factory", tasks: [],
    });
    saveRaidPlanSnapshot(db, plannedId, {
      hash: "planned", capturedAt: "2026-08-01T02:00:00Z", map: "Factory",
      tasks: [{ taskId: "task", name: "Task", targets: [
        { objectiveId: "objective", description: "Advance", current: 0, target: 1 },
      ] }],
    });

    expect(missionEvidence(db)).toMatchObject({
      capturedPlanRaids: 2,
      plannedRaids: 1,
      reviewedPlannedRaids: 0,
      reviewCoverage: 0,
      planHitRate: null,
      objectiveHitRate: null,
      history: [],
    });
    db.close();
  });
});
