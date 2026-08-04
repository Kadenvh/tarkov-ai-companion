import type { AcquisitionItem, AcquisitionPlan, AcquisitionRoute } from "./quartermaster.js";

export interface OwnedItemCount {
  /** Total copies owned, including the FIR subset. */
  total: number;
  /** Copies whose Found in Raid status is still intact. */
  fir: number;
}

export interface PreparationState {
  schemaVersion: 1;
  budgetRubles: number | null;
  maxLossRubles: number | null;
  owned: Record<string, OwnedItemCount>;
  ready: string[];
  updatedAt: string | null;
}

export interface PreparedAcquisitionItem extends AcquisitionItem {
  ownedCount: number;
  shortage: number;
  remainingCostRubles: number;
  replacementExposureRubles: number;
  ready: boolean;
  status: "ready" | "owned" | "acquire" | "find";
  craftAvailable: boolean;
}

export interface EconomySummary {
  budgetRubles: number | null;
  requiredSpendRubles: number;
  budgetRemainingRubles: number | null;
  budgetShortfallRubles: number;
  replacementExposureRubles: number;
  maxLossRubles: number | null;
  overLossLimitRubles: number;
  immediateLines: number;
  readyLines: number;
}

export interface PreparedAcquisitionPlan extends Omit<AcquisitionPlan, "items"> {
  items: PreparedAcquisitionItem[];
  economy: EconomySummary;
}

export const EMPTY_PREPARATION_STATE: PreparationState = {
  schemaVersion: 1,
  budgetRubles: null,
  maxLossRubles: null,
  owned: {},
  ready: [],
  updatedAt: null,
};

export function preparationItemKey(item: Pick<AcquisitionItem, "itemId" | "fir">): string {
  return `${item.itemId}:${item.fir ? "fir" : "normal"}`;
}

function routeUnitCost(item: AcquisitionItem): number {
  const routes: AcquisitionRoute[] = [item.route, ...item.alternatives];
  const priced = routes
    .filter((route) => route.kind !== "find-in-raid")
    .map((route) => route.unitCost ?? ((route.totalCost ?? 0) / Math.max(1, item.count)))
    .filter((cost) => Number.isFinite(cost) && cost > 0);
  return priced.length > 0 ? Math.min(...priced) : 0;
}

function isLongTerm(item: AcquisitionItem): boolean {
  return item.reasons.includes("long-term:free-task");
}

/** Apply explicit, player-entered economy facts without claiming a live stash feed. */
export function applyPreparationState(
  plan: AcquisitionPlan,
  state: PreparationState,
): PreparedAcquisitionPlan {
  const confirmed = new Set(state.ready);
  const items = plan.items.map<PreparedAcquisitionItem>((item) => {
    const owned = state.owned[item.itemId] ?? { total: 0, fir: 0 };
    const ownedCount = item.fir ? owned.fir : owned.total;
    const shortage = Math.max(0, item.count - ownedCount);
    const unitCost = routeUnitCost(item);
    const purchasable = item.route.kind !== "find-in-raid";
    const remainingCostRubles = purchasable ? Math.round(shortage * unitCost) : 0;
    const replacementExposureRubles = item.reasons.includes("required-equipment")
      ? Math.round(item.count * unitCost)
      : 0;
    const ready = confirmed.has(preparationItemKey(item));
    return {
      ...item,
      ownedCount,
      shortage,
      remainingCostRubles,
      replacementExposureRubles,
      ready,
      status: ready ? "ready" : shortage === 0 ? "owned" : purchasable ? "acquire" : "find",
      craftAvailable:
        item.route.kind === "craft" || item.alternatives.some((route) => route.kind === "craft"),
    };
  });

  const immediate = items.filter((item) => !isLongTerm(item));
  const requiredSpendRubles = immediate.reduce((sum, item) => sum + item.remainingCostRubles, 0);
  const replacementExposureRubles = immediate.reduce(
    (sum, item) => sum + item.replacementExposureRubles,
    0,
  );
  const budgetRemainingRubles =
    state.budgetRubles === null ? null : state.budgetRubles - requiredSpendRubles;
  return {
    ...plan,
    items,
    economy: {
      budgetRubles: state.budgetRubles,
      requiredSpendRubles,
      budgetRemainingRubles,
      budgetShortfallRubles: Math.max(0, -(budgetRemainingRubles ?? 0)),
      replacementExposureRubles,
      maxLossRubles: state.maxLossRubles,
      overLossLimitRubles:
        state.maxLossRubles === null
          ? 0
          : Math.max(0, replacementExposureRubles - state.maxLossRubles),
      immediateLines: immediate.length,
      readyLines: immediate.filter((item) => item.ready || item.shortage === 0).length,
    },
  };
}
