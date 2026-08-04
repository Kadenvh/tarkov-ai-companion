import { describe, expect, it } from "vitest";
import type { RaidObservation } from "../src/api/types";
import { filterObservations, ledgerCsv, needsReview, summarizeLedger } from "../src/lib/ledger";

function raid(overrides: Partial<RaidObservation> = {}): RaidObservation {
  return {
    id: 1, sid: "s", map: "woods", mode: "regular", queuedAt: "2026-08-01T00:00:00Z",
    startedAt: "2026-08-01T00:01:00Z", endedAt: "2026-08-01T00:21:00Z", queueSec: 60,
    durationSec: 1200, outcome: "unknown", source: "live", version: "1", schemaVersion: 1,
    evidence: { positions: 0, questEvents: 1, perfSamples: 0, connectorReadings: 0, raidPulses: 0 },
    annotation: null, plan: null, ...overrides,
  };
}

describe("raid ledger view model", () => {
  it("keeps active raids out of the review queue", () => {
    const active = raid({ id: 2, endedAt: null });
    expect(needsReview(active)).toBe(false);
    expect(filterObservations([active, raid()], { filter: "backlog", map: "", query: "" })).toHaveLength(1);
  });

  it("summarizes completed evidence without treating unknown as a death", () => {
    const reviewed = raid({ id: 2, outcome: "survived", annotation: {
      raidXp: 8500, notes: null, tags: ["solo"], objectivesAdvanced: ["Signal"],
      updatedAt: "2026-08-01T01:00:00Z",
    } });
    const summary = summarizeLedger([raid(), reviewed, raid({ id: 3, endedAt: null })]);
    expect(summary).toMatchObject({ completed: 2, incomplete: 1, reviewed: 1, backlog: 1, decidedOutcomes: 1, decidedSurvivalRate: 1 });
    expect(summary.objectiveEvidenceRate).toBe(1);
  });

  it("filters searchable reviewed history and exports quoted CSV", () => {
    const reviewed = raid({ annotation: {
      raidXp: 4200, notes: "Good route", tags: ["solo"], objectivesAdvanced: [],
      updatedAt: "2026-08-01T01:00:00Z",
    } });
    expect(filterObservations([reviewed], { filter: "reviewed", map: "woods", query: "route" })).toEqual([reviewed]);
    expect(ledgerCsv([reviewed])).toContain('"4200"');
  });

  it("keeps interrupted captures inspectable without making them reviewable", () => {
    const incomplete = raid({ id: 9, endedAt: null });
    expect(filterObservations([raid(), incomplete], { filter: "incomplete", map: "", query: "" })).toEqual([incomplete]);
  });
});
