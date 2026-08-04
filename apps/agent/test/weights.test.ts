import { describe, expect, it } from "vitest";
import { proposeWeights, type FingerprintLike } from "../src/weights.js";
import { DEFAULT_WEIGHTS } from "../src/types.js";

const fingerprint = (over: Partial<FingerprintLike> = {}): FingerprintLike => ({
  features: {},
  sampleSizes: { raids: 20, decidedRaids: 16, questEvents: 30, sessions: 5 },
  lowConfidence: false,
  ...over,
});

describe("learned global weights proposer", () => {
  it("raises task value for task-focused play with a rationale", () => {
    const proposal = proposeWeights({
      fingerprint: fingerprint({ features: { task_focus_ratio: 2.5 } }),
      weights: DEFAULT_WEIGHTS,
    });
    const change = proposal.changes.find((candidate) => candidate.key === "task");
    expect(change?.to).toBeGreaterThan(change?.from ?? 0);
    expect(change?.rationale).toMatch(/task-focused/);
  });

  it("raises XP value for low task-event density", () => {
    const proposal = proposeWeights({
      fingerprint: fingerprint({ features: { task_focus_ratio: 0.3 } }),
      weights: DEFAULT_WEIGHTS,
    });
    expect(proposal.changes.find((candidate) => candidate.key === "xp")?.to).toBeGreaterThan(DEFAULT_WEIGHTS.xp);
  });

  it("does not infer player utility from per-map outcomes", () => {
    const proposal = proposeWeights({
      fingerprint: fingerprint({ features: { map_share_lighthouse: 0.9, survival_rate: 0.1, task_focus_ratio: 1 } }),
      weights: DEFAULT_WEIGHTS,
    });
    expect(proposal).toEqual({ proposed: DEFAULT_WEIGHTS, changes: [], noChange: true });
  });

  it("makes no adjustment on low-confidence evidence", () => {
    const proposal = proposeWeights({
      fingerprint: fingerprint({ features: { task_focus_ratio: 3 }, lowConfidence: true }),
      weights: DEFAULT_WEIGHTS,
    });
    expect(proposal.changes).toHaveLength(0);
  });

  it("is deterministic and never mutates input weights", () => {
    const weights = { ...DEFAULT_WEIGHTS };
    const input = { fingerprint: fingerprint({ features: { task_focus_ratio: 2.5 } }), weights };
    const before = JSON.stringify(weights);
    expect(JSON.stringify(proposeWeights(input))).toBe(JSON.stringify(proposeWeights(input)));
    expect(JSON.stringify(weights)).toBe(before);
  });
});
