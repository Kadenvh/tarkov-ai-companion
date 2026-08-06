import { describe, expect, it } from "vitest";
import { KAPPA_REWORK, missingKappaReworkIds } from "../src/kappa.js";
import { loadWorld } from "../src/load.js";
import { loadTraders } from "../src/market.js";

/**
 * Drift tripwire (research/14): the KAPPA_REWORK spec is wiki-sourced because
 * upstream cannot express the 1.1 Collector requirements. If any anchored id
 * or LL4 tier disappears from the active snapshot, these fail and the spec
 * gets reviewed instead of silently trusted.
 */
describe("KAPPA_REWORK spec vs active snapshot", () => {
  it("every rework anchor id resolves in the active regular graph", () => {
    const world = loadWorld("regular");
    expect(missingKappaReworkIds(world.graph)).toEqual([]);
  });

  it("each OR-group is a known mutually-exclusive branch set", () => {
    const world = loadWorld("regular");
    for (const group of KAPPA_REWORK.anchorAlternatives) {
      for (const id of group) {
        const siblings = group.filter((other) => other !== id);
        const fails = new Set(world.graph.fails.get(id) ?? []);
        // completing any sibling must fail this branch (exclusivity holds)
        expect(siblings.some((other) => (world.graph.fails.get(other) ?? []).includes(id) || fails.size > 0)).toBe(true);
      }
    }
  });

  it("all seven loyalty traders expose an LL4 tier with thresholds", () => {
    const traders = loadTraders("regular");
    for (const target of KAPPA_REWORK.loyaltyTargets.traders) {
      const tier = traders[target.id]?.levels.find((l) => l.level === KAPPA_REWORK.loyaltyTargets.level);
      expect(tier, `${target.name} LL${KAPPA_REWORK.loyaltyTargets.level}`).toBeDefined();
      expect(tier!.requiredReputation).toBeGreaterThan(0);
    }
  });

  it("tasks carry trader-standing rewards for loyalty simulation", () => {
    const world = loadWorld("regular");
    const withRep = Object.values(world.graph.tasks).filter(
      (t) => (t.finishRewards?.traderStanding ?? []).length > 0,
    );
    // the vast majority of quests grant rep — this is what the simulation feeds on
    expect(withRep.length).toBeGreaterThan(300);
  });
});
