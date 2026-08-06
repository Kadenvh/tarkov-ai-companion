import type { TaskGraph } from "./graph.js";

/**
 * The EFT 1.1 (KORD BREACH) Collector/Kappa rework, expressed against stable
 * tarkov.dev ids (research/14, SPEC backlog #12).
 *
 * Provenance: EFT wiki Collector page rewritten post-patch 2026-08-03/04 and
 * admin-protected, corroborated by BSG's pre-patch announcement. Upstream
 * tarkov.dev task data cannot express these requirements (the OR-group and
 * trader-rep gates have no schema slot), so this spec is maintained here and
 * validated against the active snapshot by test — if an id disappears
 * upstream, the tripwire fails and this file gets reviewed, not silently
 * trusted.
 *
 * Collector itself (`5c51aac186f77432ea65c552`) is deliberately NOT a goal
 * anchor: its upstream taskRequirements still encode the legacy ~70-prereq
 * closure, and including it would drag that stale closure into every Kappa
 * plan. Reintroduce it as the apex target once upstream reflects the rework.
 */
export const KAPPA_REWORK = {
  observed: "2026-08-04",
  /** always-required quest anchors */
  anchorTasks: [
    "5c0bde0986f77479cf22c2f8", // A Shooter Born in Heaven
    "5bc480a686f7741af0342e29", // The Tarkov Shooter - Part 4
    "5ae4495c86f7744e87761355", // Sew it Good - Part 2 (wiki-sourced; press said Part 4)
  ],
  /** any-one-of groups; each is a known mutually-exclusive branch set */
  anchorAlternatives: [
    [
      "597a0f5686f774273b74f676", // Chemical - Part 4
      "597a171586f77405ba6887d3", // Big Customer
      "597a160786f77477531d39d2", // Out of Curiosity
    ],
  ],
  /** loyalty level 4 required with each of these traders */
  loyaltyTargets: {
    level: 4,
    traders: [
      { id: "54cb57776803fa99248b456e", name: "Therapist" },
      { id: "54cb50c76803fa8b248b4571", name: "Prapor" },
      { id: "5935c25fb3acc3127c3d8cd9", name: "Peacekeeper" },
      { id: "5a7c2eca46aef81a7ca2145d", name: "Mechanic" },
      { id: "5c0647fdd443bc2504c2d371", name: "Jaeger" },
      { id: "58330581ace78e27b8b10cee", name: "Skier" },
      { id: "5ac3b934156ae10c4430e83c", name: "Ragman" },
    ],
  },
  /** Scav karma — not plannable from PMC tasks; tracked as a constraint */
  fence: { id: "579dc571d53a0658a154fbec", name: "Fence", reputation: 3 },
} as const;

/** Rework ids absent from a graph — non-empty means fall back to legacy flags. */
export function missingKappaReworkIds(graph: TaskGraph): string[] {
  const all = [...KAPPA_REWORK.anchorTasks, ...KAPPA_REWORK.anchorAlternatives.flat()];
  return all.filter((id) => !graph.tasks[id]);
}
