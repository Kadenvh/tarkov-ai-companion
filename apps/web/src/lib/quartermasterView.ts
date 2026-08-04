/**
 * Quartermaster view-model (M5.4) — grouping/totals over the CONTRACTS §7
 * AcquisitionPlan. Pure, unit-tested.
 */

import type { AcquisitionItem, AcquisitionPlan, RouteKind } from "../api/types";
import { neededByRaid } from "./planView";

export const ROUTE_LABELS: Record<RouteKind, string> = {
  flea: "Buy — flea market",
  trader: "Buy — trader",
  barter: "Barter",
  craft: "Craft",
  "find-in-raid": "Find in raid",
};

export interface QuartermasterTotals {
  totalRubles: number;
  itemLines: number;
  units: number;
  firLines: number;
  craftLines: number;
  raids: number;
}

export interface PreparationLane {
  raid: number;
  acquire: AcquisitionItem[];
  find: AcquisitionItem[];
  totalRubles: number;
}

export function buildPreparationLanes(
  plan: AcquisitionPlan | null | undefined,
): PreparationLane[] {
  if (!plan) return [];
  const lanes = Array.from({ length: plan.raids }, (_, index) => ({
    raid: index + 1,
    acquire: [] as AcquisitionItem[],
    find: [] as AcquisitionItem[],
    totalRubles: 0,
  }));
  for (const item of plan.items) {
    if (item.reasons.includes("long-term:free-task")) continue;
    const lane = lanes[Math.min(plan.raids, neededByRaid(item)) - 1];
    if (!lane) continue;
    if (item.route.kind === "find-in-raid") lane.find.push(item);
    else lane.acquire.push(item);
    lane.totalRubles += item.remainingCostRubles ?? item.route.totalCost ?? 0;
  }
  return lanes.filter((lane) => lane.acquire.length > 0 || lane.find.length > 0);
}

export function longTermItems(
  plan: AcquisitionPlan | null | undefined,
): AcquisitionItem[] {
  return plan?.items.filter((item) => item.reasons.includes("long-term:free-task")) ?? [];
}

/** Header totals for the whole acquisition plan. */
export function planTotals(plan: AcquisitionPlan | null | undefined): QuartermasterTotals {
  if (!plan) return { totalRubles: 0, itemLines: 0, units: 0, firLines: 0, craftLines: 0, raids: 0 };
  return {
    totalRubles: plan.economy?.requiredSpendRubles ?? plan.totalRubles,
    itemLines: plan.items.length,
    units: plan.items.reduce((s, it) => s + it.count, 0),
    firLines: plan.items.filter((it) => it.fir).length,
    craftLines: plan.items.filter((it) => it.route.kind === "craft").length,
    raids: plan.raids,
  };
}

/** Machine reasons -> readable "why" lines for the expander (M3.6 explainability). */
export function explainReasons(item: AcquisitionItem): string[] {
  const out: string[] = [];
  for (const reason of item.reasons) {
    const neededBy = /^needed-by:raid-(\d+)$/.exec(reason);
    if (neededBy) {
      out.push(`Needed before raid ${neededBy[1]}`);
      continue;
    }
    if (reason === "fir-required") {
      out.push("Must be Found in Raid — purchases don't count");
      continue;
    }
    if (reason === "long-term:free-task") {
      out.push("Long-term hand-in — keep it when found, but it does not block the next raid");
      continue;
    }
    if (reason === "required-key") {
      out.push("Required key for a planned objective");
      continue;
    }
    if (reason === "required-marker") {
      out.push("Required marker for a planned objective");
      continue;
    }
    if (reason === "required-equipment") {
      out.push("Required weapon or worn equipment for a planned objective");
      continue;
    }
    if (reason === "route:find-in-raid:fir-required") continue; // covered above
    if (reason === "alternative:craft-output-counts-as-fir") {
      out.push("Hideout craft output counts as Found in Raid (alternative)");
      continue;
    }
    if (reason === "route:find-in-raid:no-feasible-purchase") {
      out.push("No purchasable route at your current level/traders — find it in raid");
      continue;
    }
    if (reason === "assumed:hideout-built") {
      out.push("Assumes the hideout station is built — verify before starting the craft");
      continue;
    }
    const cheapest = /^route:([a-z-]+):cheapest-feasible$/.exec(reason);
    if (cheapest) {
      out.push(`Cheapest route you can use right now: ${cheapest[1]}`);
      continue;
    }
    const skipped = /^skipped-cheaper:([a-z-]+):(.+)$/.exec(reason);
    if (skipped) {
      out.push(`A cheaper ${skipped[1]} route exists but is gated (${skipped[2]})`);
      continue;
    }
    const blocked = /^blocked:([a-z-]+):(.+)$/.exec(reason);
    if (blocked) {
      out.push(`${blocked[1]} route blocked: ${blocked[2]}`);
      continue;
    }
    out.push(reason);
  }
  return out;
}
