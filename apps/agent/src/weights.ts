import { z } from "zod";
import { PlannerWeightsSchema, type PlannerWeights } from "./types.js";

/**
 * Learned weights (M4.5): a PURE, deterministic function from the playstyle
 * fingerprint (@tac/insights via GET /api/insights/fingerprint) and current
 * planner weights to a PROPOSED global delta with a rationale per change.
 * Map selection remains an output of objective compatibility and progression
 * value. Never auto-applied — surfaced via GET /propose-weights and only
 * written when the user confirms (CONTRACTS §8).
 * @tier T0
 */

/** minimum total raids before global (non-map) adjustments */
export const MIN_GLOBAL_SAMPLE = 5;

export const FingerprintSchema = z.object({
  features: z.record(z.string(), z.number()),
  sampleSizes: z.object({
    raids: z.number(),
    decidedRaids: z.number(),
    questEvents: z.number(),
    sessions: z.number(),
  }),
  lowConfidence: z.boolean(),
});
export type FingerprintLike = z.infer<typeof FingerprintSchema>;

export interface WeightChange {
  key: string;
  from: number;
  to: number;
  rationale: string;
}

export interface WeightsProposal {
  proposed: PlannerWeights;
  changes: WeightChange[];
  /** true when nothing had enough sample to justify a change */
  noChange: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round2 = (v: number): number => Math.round(v * 100) / 100;

export function proposeWeights(input: {
  fingerprint: FingerprintLike;
  weights: PlannerWeights;
}): WeightsProposal {
  const fingerprint = FingerprintSchema.parse(input.fingerprint);
  const current = PlannerWeightsSchema.parse(input.weights);
  const proposed: PlannerWeights = { ...current };
  const changes: WeightChange[] = [];

  if (!fingerprint.lowConfidence && fingerprint.sampleSizes.raids >= MIN_GLOBAL_SAMPLE) {
    const focus = fingerprint.features["task_focus_ratio"] ?? 0;
    if (focus >= 2) {
      const from = proposed.task;
      const to = round2(clamp(from * 1.2, 0.5, 2));
      if (to !== from) {
        proposed.task = to;
        changes.push({
          key: "task",
          from,
          to,
          rationale: `Your journal shows task-focused play (${focus} quest events per raid) — weighting task completion up.`,
        });
      }
    } else if (focus > 0 && focus <= 0.5) {
      const from = proposed.xp;
      const to = round2(clamp(from * 1.2, 0.05, 0.5));
      if (to !== from) {
        proposed.xp = to;
        changes.push({
          key: "xp",
          from,
          to,
          rationale: `Few quest events per raid (${focus}) suggests loot/XP-focused play — weighting raw XP up slightly.`,
        });
      }
    }
  }

  return { proposed, changes, noChange: changes.length === 0 };
}
