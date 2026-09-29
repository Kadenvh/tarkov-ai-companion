import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useApp } from "../store";
import {
  buildPreparationLanes,
  explainReasons,
  longTermItems,
  planTotals,
  ROUTE_LABELS,
} from "../lib/quartermasterView";
import { fmtMinutes, fmtNumber, fmtRubles } from "../lib/format";
import { Badge, Empty } from "../components/common";
import type { AcquisitionItem, AcquisitionRoute, PreparationState } from "../api/types";
import { mapDisplayName } from "../lib/maps";
import { StoryPreparation } from "../components/StoryPreparation";
import { MapTaskPreparation } from "../components/MapTaskPreparation";

const LEGACY_READINESS_KEY = "tac-preparation-ready";
type PreparationDraft = Omit<PreparationState, "schemaVersion" | "updatedAt">;

function itemKey(item: AcquisitionItem): string {
  return `${item.itemId}:${item.fir ? "fir" : "normal"}`;
}

function routeSummary(route: AcquisitionRoute): string {
  const parts = [route.detail];
  if (route.totalCost) parts.push(fmtRubles(route.totalCost));
  if (route.craftMinutes) parts.push(fmtMinutes(route.craftMinutes));
  return parts.join(" · ");
}

function draftOf(state: PreparationState): PreparationDraft {
  return {
    budgetRubles: state.budgetRubles,
    maxLossRubles: state.maxLossRubles,
    owned: state.owned,
    ready: state.ready,
  };
}

function optionalRubles(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value.replace(/[^\d]/g, ""));
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : null;
}

function PreparationItem({
  item,
  owned,
  isReady,
  onOwned,
  onToggle,
}: {
  item: AcquisitionItem;
  owned: number;
  isReady: boolean;
  onOwned: (count: number) => void;
  onToggle: () => void;
}): ReactNode {
  const reasons = explainReasons(item);
  const status = isReady ? "confirmed" : owned >= item.count ? "covered" : `${item.count - owned} short`;
  return (
    <div className={`preparation-item${isReady || owned >= item.count ? " ready" : ""}`}>
      <div className="preparation-item-main">
        <label className="preparation-check">
          <input type="checkbox" checked={isReady} onChange={onToggle} />
          <span>
            <strong>{item.count}× {item.name}</strong>{" "}
            {item.fir ? <Badge kind="fir">FIR</Badge> : null}
            {item.reasons.includes("required-key") ? <Badge>KEY</Badge> : null}
            {item.reasons.includes("required-marker") ? <Badge>MARKER</Badge> : null}
            {item.reasons.includes("required-equipment") ? <Badge>EQUIPMENT</Badge> : null}
            {item.craftAvailable ? <Badge>CRAFTABLE</Badge> : null}
            <span className="preparation-route">
              {ROUTE_LABELS[item.route.kind]} · {routeSummary(item.route)}
            </span>
          </span>
        </label>
        <label className="ownership-input">
          <span>{item.fir ? "FIR owned" : "Owned"}</span>
          <input
            type="number"
            min="0"
            max="10000"
            value={owned}
            onChange={(event) => onOwned(Math.max(0, Number(event.target.value) || 0))}
          />
          <small>{status}</small>
        </label>
      </div>
      {item.remainingCostRubles > 0 || item.replacementExposureRubles > 0 ? (
        <div className="economy-line">
          {item.remainingCostRubles > 0 ? <span>Remaining: {fmtRubles(item.remainingCostRubles)}</span> : null}
          {item.replacementExposureRubles > 0 ? (
            <span>Replacement exposure: {fmtRubles(item.replacementExposureRubles)}</span>
          ) : null}
        </div>
      ) : null}
      <details className="expander">
        <summary>Why this, and alternatives</summary>
        <ul>
          {item.forTasks.length > 0 ? <li>Required for {item.forTasks.map((task) => task.name).join(", ")}</li> : null}
          {reasons.map((reason) => <li key={reason}>{reason}</li>)}
          {item.alternatives.map((route, index) => (
            <li key={`${route.kind}:${index}`}>Alternative: {ROUTE_LABELS[route.kind]} — {routeSummary(route)}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}

export function QuartermasterView(): ReactNode {
  const { quartermaster, preparation, savePreparation, horizon, plan, profileKey, pushToast } = useApp();
  const [draft, setDraft] = useState<PreparationDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const migrated = useRef(new Set<string>());

  useEffect(() => {
    if (preparation) setDraft(draftOf(preparation));
  }, [preparation]);

  useEffect(() => {
    if (!preparation || preparation.updatedAt || migrated.current.has(profileKey)) return;
    migrated.current.add(profileKey);
    try {
      const legacy = JSON.parse(localStorage.getItem(LEGACY_READINESS_KEY) ?? "{}") as Record<string, unknown>;
      const keys = legacy[profileKey || "default"];
      if (!Array.isArray(keys) || keys.length === 0) return;
      void savePreparation({ ...draftOf(preparation), ready: keys.filter((key): key is string => typeof key === "string") })
        .then(() => localStorage.removeItem(LEGACY_READINESS_KEY));
    } catch {
      // Invalid legacy browser state is intentionally ignored.
    }
  }, [preparation, profileKey, savePreparation]);

  const lanes = useMemo(() => buildPreparationLanes(quartermaster), [quartermaster]);
  const backlog = useMemo(() => longTermItems(quartermaster), [quartermaster]);
  const totals = planTotals(quartermaster);
  const economy = quartermaster?.economy ?? {
    budgetRubles: null,
    requiredSpendRubles: totals.totalRubles,
    budgetRemainingRubles: null,
    budgetShortfallRubles: 0,
    replacementExposureRubles: 0,
    maxLossRubles: null,
    overLossLimitRubles: 0,
    immediateLines: lanes.reduce((sum, lane) => sum + lane.acquire.length + lane.find.length, 0),
    readyLines: 0,
  };
  const dirty = Boolean(preparation && draft && JSON.stringify(draft) !== JSON.stringify(draftOf(preparation)));

  const setOwned = (item: AcquisitionItem, count: number): void => {
    setDraft((current) => {
      if (!current) return current;
      const before = current.owned[item.itemId] ?? { total: 0, fir: 0 };
      const next = item.fir
        ? { total: Math.max(before.total, count), fir: count }
        : { total: count, fir: Math.min(before.fir, count) };
      return { ...current, owned: { ...current.owned, [item.itemId]: next } };
    });
  };

  const toggle = (item: AcquisitionItem): void => {
    setDraft((current) => {
      if (!current) return current;
      const ready = new Set(current.ready);
      const key = itemKey(item);
      ready.has(key) ? ready.delete(key) : ready.add(key);
      return { ...current, ready: [...ready].sort() };
    });
  };

  const save = async (): Promise<void> => {
    if (!draft) return;
    setSaving(true);
    try {
      await savePreparation(draft);
      pushToast("info", "Ownership, budget, and risk limits saved for this profile.", "Preparation saved");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="pagehead">
        <h2>Raid Preparation</h2>
        <span className="count">economy-aware · plan-bound</span>
      </div>
      <p className="sub">
        TarkovTracker owns progression, Tarkov.dev supplies economy facts, and Rat Scanner identifies individual items.
        The Companion combines those baselines with your explicit ownership and risk limits to make the next raids actionable.
      </p>

      <StoryPreparation />
      <MapTaskPreparation />

      {draft ? (
        <section className="card economy-profile">
          <div>
            <span className="eyebrow">Profile economy</span>
            <h3>What can we spend—and afford to lose?</h3>
            <p className="sub">Manual facts only. FIR counts are a subset of total owned; nothing here claims live stash access.</p>
          </div>
          <label>
            <span>Available budget</span>
            <input type="text" inputMode="numeric" placeholder="Unknown" value={draft.budgetRubles ?? ""}
              onChange={(event) => setDraft({ ...draft, budgetRubles: optionalRubles(event.target.value) })} />
          </label>
          <label>
            <span>Max replacement loss</span>
            <input type="text" inputMode="numeric" placeholder="Unknown" value={draft.maxLossRubles ?? ""}
              onChange={(event) => setDraft({ ...draft, maxLossRubles: optionalRubles(event.target.value) })} />
          </label>
          <button className="primary" disabled={!dirty || saving} onClick={() => void save()}>
            {saving ? "Saving…" : dirty ? "Save economy profile" : "Saved"}
          </button>
        </section>
      ) : null}

      {!quartermaster ? (
        <Empty>No preparation plan yet — set goals and generate a raid plan first.</Empty>
      ) : quartermaster.items.length === 0 ? (
        <Empty>Nothing needs acquiring for the next {totals.raids || horizon} raids.</Empty>
      ) : (
        <>
          <div className="preparation-summary card">
            <div>
              <span className="eyebrow">Actionable readiness</span>
              <strong>{economy.readyLines}/{economy.immediateLines} immediate lines covered</strong>
            </div>
            <progress max={Math.max(1, economy.immediateLines)} value={economy.readyLines} />
            <div className="preparation-totals">
              <span>{fmtRubles(economy.requiredSpendRubles)} still to acquire</span>
              <span className={economy.budgetShortfallRubles > 0 ? "danger-text" : ""}>
                {economy.budgetRubles === null
                  ? "Budget unknown"
                  : economy.budgetShortfallRubles > 0
                    ? `${fmtRubles(economy.budgetShortfallRubles)} over budget`
                    : `${fmtRubles(economy.budgetRemainingRubles ?? 0)} budget left`}
              </span>
              <span className={economy.overLossLimitRubles > 0 ? "danger-text" : ""}>
                {fmtRubles(economy.replacementExposureRubles)} replacement exposure
              </span>
              <span>{fmtNumber(totals.units)} required units · {totals.firLines} FIR lines</span>
            </div>
          </div>

          {quartermaster.craftSchedule.length > 0 ? (
            <div className="card preparation-deadlines">
              <span className="eyebrow">Start these crafts</span>
              {quartermaster.craftSchedule.map((craft, index) => {
                const item = quartermaster.items.find((entry) => entry.itemId === craft.itemId);
                return <div className="deadline-row" key={`${craft.itemId}:${index}`}>
                  <strong>{item?.name ?? craft.itemId}</strong>
                  <span>{craft.station} · {fmtMinutes(craft.minutes)}</span>
                  <span>{new Date(craft.startBy).toLocaleString()}</span>
                </div>;
              })}
            </div>
          ) : null}

          <div className="preparation-lanes">
            {lanes.map((lane) => (
              <section className="card preparation-lane" key={lane.raid}>
                <div className="preparation-lane-head">
                  <div><span className="eyebrow">Before raid {lane.raid}</span><h3>
                    {plan?.raids[lane.raid - 1]
                      ? plan.mapNames?.[plan.raids[lane.raid - 1]!.map] ?? mapDisplayName(plan.raids[lane.raid - 1]!.map)
                      : `${lane.acquire.length + lane.find.length} preparation actions`}
                  </h3></div>
                  {lane.totalRubles > 0 ? <Badge>{fmtRubles(lane.totalRubles)} remaining</Badge> : <Badge>COVERED / FIND</Badge>}
                </div>
                {lane.acquire.length > 0 ? <div className="preparation-section"><h4>Acquire before queueing</h4>
                  {lane.acquire.map((item) => <PreparationItem item={item} owned={draft?.owned[item.itemId]?.[item.fir ? "fir" : "total"] ?? item.ownedCount ?? 0}
                    isReady={draft?.ready.includes(itemKey(item)) ?? item.ready} key={itemKey(item)} onOwned={(count) => setOwned(item, count)} onToggle={() => toggle(item)} />)}
                </div> : null}
                {lane.find.length > 0 ? <div className="preparation-section"><h4>Find during the raid</h4>
                  {lane.find.map((item) => <PreparationItem item={item} owned={draft?.owned[item.itemId]?.[item.fir ? "fir" : "total"] ?? item.ownedCount ?? 0}
                    isReady={draft?.ready.includes(itemKey(item)) ?? item.ready} key={itemKey(item)} onOwned={(count) => setOwned(item, count)} onToggle={() => toggle(item)} />)}
                </div> : null}
              </section>
            ))}
          </div>

          {backlog.length > 0 ? <section className="card preparation-lane">
            <div className="preparation-lane-head"><div><span className="eyebrow">Keep when found</span><h3>Long-term collection · does not block your next raid</h3></div><Badge>{backlog.length} lines</Badge></div>
            <div className="preparation-section">{backlog.map((item) => <PreparationItem item={item} owned={draft?.owned[item.itemId]?.[item.fir ? "fir" : "total"] ?? item.ownedCount ?? 0}
              isReady={draft?.ready.includes(itemKey(item)) ?? item.ready} key={itemKey(item)} onOwned={(count) => setOwned(item, count)} onToggle={() => toggle(item)} />)}</div>
          </section> : null}

          <p className="sub">Ownership is player-entered and timestamped per profile. On Zoe this stays read-mostly: TarkovMonitor remains the sole TarkovTracker writer.</p>
        </>
      )}
    </div>
  );
}
