import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../src/db.js";
import { listRaidObservations, reviewRaid, saveRaidPlanSnapshot } from "../src/ledger.js";

const databases: ReturnType<typeof openDatabase>[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

function seededDb(): { db: ReturnType<typeof openDatabase>; raidId: number } {
  const db = openDatabase(":memory:");
  databases.push(db);
  const result = db.prepare(`INSERT INTO raids
    (sid, map, mode, started_at, ended_at, duration_sec, outcome, source)
    VALUES ('s1', 'woods', 'regular', '2026-08-01T00:00:00Z', '2026-08-01T00:20:00Z', 1200, 'unknown', 'live')`).run();
  return { db, raidId: Number(result.lastInsertRowid) };
}

describe("raid ledger", () => {
  it("joins the raid-start plan snapshot into the observation", () => {
    const { db, raidId } = seededDb();
    saveRaidPlanSnapshot(db, raidId, {
      hash: "plan-1",
      capturedAt: "2026-08-01T00:00:00Z",
      map: "woods",
      tasks: [{ taskId: "task-1", name: "Signal", targets: [{ objectiveId: "o1", description: "Visit", current: 0, target: 1 }] }],
    });
    expect(listRaidObservations(db)[0]?.plan).toMatchObject({ hash: "plan-1", tasks: [{ name: "Signal" }] });
  });

  it("stores a complete review in one transaction", () => {
    const { db, raidId } = seededDb();
    const observation = reviewRaid(db, raidId, {
      outcome: "survived", durationSec: 1320, raidXp: 9600, notes: "Worked",
      tags: ["solo"], objectivesAdvanced: ["o1"],
    });
    expect(observation).toMatchObject({ outcome: "survived", durationSec: 1320, annotation: { raidXp: 9600, objectivesAdvanced: ["o1"] } });
  });

  it("can review a raid older than the default 100-row ledger window", () => {
    const { db, raidId } = seededDb();
    const insert = db.prepare(`INSERT INTO raids
      (sid, map, mode, started_at, ended_at, outcome, source)
      VALUES (?, 'woods', 'regular', ?, ?, 'unknown', 'live')`);
    for (let index = 0; index < 101; index++) {
      const minute = String(index % 60).padStart(2, "0");
      insert.run(`new-${index}`, `2026-08-02T01:${minute}:00Z`, `2026-08-02T01:${minute}:30Z`);
    }

    const observation = reviewRaid(db, raidId, {
      outcome: "died", durationSec: null, raidXp: 1200, notes: null,
      tags: [], objectivesAdvanced: [],
    });

    expect(observation).toMatchObject({ id: raidId, outcome: "died", annotation: { raidXp: 1200 } });
  });
});
