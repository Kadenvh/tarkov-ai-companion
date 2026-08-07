/**
 * Raid Route (M5.2) — the default, glance-distance view. Raid cards built
 * by lib/planView.ts from GET /api/plan + GET /api/quartermaster; live via
 * WS plan.updated (store refetches) and raid.started/ended (banner in App).
 */

import { useState, type ReactNode } from "react";
import { useApp } from "../store";
import { buildPlanVM, warningText, type RaidCardVM } from "../lib/planView";
import { mapDisplayName } from "../lib/maps";
import { fmtRubles, timeAgo } from "../lib/format";
import { Badge, Empty } from "../components/common";
import type { AcquisitionItem, CoachBriefingResponse, PlannedRaidTask } from "../api/types";

function TaskValue({ task }: { task: PlannedRaidTask }): ReactNode {
  if (!task.value) return null;
  const value = task.value;
  const goals = value.requiredFor
    .filter((goal) => goal !== "goal-path")
    .map((goal) => goal === "lightkeeper" ? "Lightkeeper" : "Kappa");
  return (
    <details className="value-receipt">
      <summary>
        Task value {value.total.toFixed(2)} · {value.effortAdjusted.toFixed(2)} per expected raid
      </summary>
      <div className="value-components">
        <span>Completion <strong>+{value.components.completion.toFixed(2)}</strong></span>
        <span>{value.experience.toLocaleString()} XP <strong>+{value.components.experience.toFixed(2)}</strong></span>
        <span>{value.downstreamGoalTasks} downstream <strong>+{value.components.progression.toFixed(2)}</strong></span>
      </div>
      {goals.length > 0 ? <div className="task-reasons">Required for {goals.join(" + ")}</div> : null}
      {value.directUnlocks.length > 0 ? (
        <div className="task-reasons">Directly unlocks {value.directUnlocks.map((unlock) => unlock.name).join(" · ")}</div>
      ) : null}
    </details>
  );
}

function CoachBriefing({ raidIndex }: { raidIndex: number }): ReactNode {
  const { api } = useApp();
  const [result, setResult] = useState<CoachBriefingResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const generate = async (): Promise<void> => {
    setLoading(true);
    try { setResult(await api.post<CoachBriefingResponse>("/api/agent/briefing", { raidIndex })); }
    finally { setLoading(false); }
  };
  return (
    <div className="card">
      <div className="review-head">
        <div><span className="eyebrow">Grounded Coach</span><h3>Pre-raid briefing</h3></div>
        {result ? <Badge kind={result.generatedBy === "model" ? "live" : "warn"}>{result.generatedBy === "model" ? "narrated" : "deterministic"}</Badge> : null}
      </div>
      {result ? (
        <>
          <p className="sub">{result.briefing}</p>
          <div className="mission-badges">
            {result.sources.map((source) => <Badge key={source.id}>[{source.id}]</Badge>)}
            {result.evidence.planHash ? <Badge>plan #{result.evidence.planHash.slice(0, 8)}</Badge> : null}
          </div>
          {result.generatedBy === "deterministic" ? <p className="note">Model unavailable; every fact above still comes from the current deterministic packet.</p> : null}
        </>
      ) : <p className="sub">Narrate the exact selected raid, preparation, economy, warnings, and progression receipt. The plan remains authoritative.</p>}
      <button className="primary" disabled={loading} onClick={() => void generate()}>{loading ? "Assembling evidence…" : result ? "Refresh briefing" : "Brief me for Raid 1"}</button>
    </div>
  );
}

function PrepLine({ item }: { item: AcquisitionItem }): ReactNode {
  const route = item.route;
  const routeText =
    route.kind === "find-in-raid"
      ? `FIR — ${route.detail}`
      : `${route.kind}: ${route.detail}${route.totalCost ? ` (${fmtRubles(route.totalCost)})` : ""}`;
  return (
    <div className="prep-item">
      <span className="count">{item.count}×</span>
      <span>{item.name}</span>
      {item.fir ? <Badge kind="fir">FIR</Badge> : null}
      <span className="route">{routeText}</span>
    </div>
  );
}

function RaidCard({ raid }: { raid: RaidCardVM }): ReactNode {
  const primary = raid.tasks[0];
  const supporting = raid.tasks.slice(1);
  const cat = raid.warnings.some((w) => w.severity === "critical")
    ? "cat-danger"
    : raid.warnings.length > 0
      ? "cat-warn"
      : raid.fillerOnly
        ? "cat-filler"
        : "";
  return (
    <div className={`card raid-card${cat ? ` ${cat}` : ""}`}>
      <div className="raid-head">
        <span className="raid-index">RAID {raid.index}</span>
        <span className="raid-map">{raid.mapName}</span>
        <span className="raid-level">
          lvl {raid.levelBefore}
          {raid.levelAfter > raid.levelBefore ? (
            <span className="up"> → {raid.levelAfter}</span>
          ) : null}
        </span>
      </div>

      {raid.mapOpportunity ? (
        <div className="map-opportunity">
          {raid.tasks.length} selected · {raid.mapOpportunity.compatibleTasks} active compatible tasks
          {raid.mapOpportunity.anyMapTasks > 0 ? ` · ${raid.mapOpportunity.anyMapTasks} work anywhere` : ""}
        </div>
      ) : null}

      {raid.routeValue ? (
        <details className="value-receipt route-value">
          <summary>Route value {raid.routeValue.total.toFixed(2)} · next raid included</summary>
          <div className="value-components">
            <span>Now <strong>+{raid.routeValue.immediate.toFixed(2)}</strong></span>
            <span>
              Next × {raid.routeValue.lookaheadDiscount.toFixed(1)}{" "}
              <strong>+{(raid.routeValue.followOn * raid.routeValue.lookaheadDiscount).toFixed(2)}</strong>
            </span>
          </div>
          {raid.routeValue.newlyAvailableTasks.length > 0 ? (
            <div className="task-reasons">
              Opens {raid.routeValue.newlyAvailableTasks.map((task) => task.name).join(" · ")}
            </div>
          ) : null}
          {raid.routeValue.freeTasksUnlocked.length > 0 ? (
            <div className="task-reasons">
              Enables between raids: {raid.routeValue.freeTasksUnlocked.map((task) => task.name).join(" · ")}
            </div>
          ) : null}
        </details>
      ) : null}

      {primary ? (
        <>
          <div className="mission-primary">
            <span className="eyebrow">Primary mission</span>
            <h3>{primary.name}</h3>
            <div className="mission-badges">
              <Badge kind={primary.intent === "progress" ? "warn" : "live"}>
                {primary.intent === "progress" ? "Make progress" : "Complete"}
              </Badge>
              {primary.estimatedRaids && primary.estimatedRaids > 1 ? (
                <Badge>~{primary.estimatedRaids} raids remaining</Badge>
              ) : null}
              {primary.feasibility ? (
                <Badge kind={primary.feasibility.confidence === "low" ? "warn" : undefined}>
                  {primary.feasibility.confidence} confidence
                </Badge>
              ) : null}
            </div>
            {(primary.targets ?? []).slice(0, 3).map((target) => (
              <div className="mission-target" key={target.id}>
                <span>{target.description}</span>
                <strong>
                  {target.current}/{target.target}
                </strong>
              </div>
            ))}
            {primary.feasibility?.bottleneck ? (
              <div className="task-reasons">
                Bottleneck: {primary.feasibility.bottleneck}
                {primary.feasibility.constraints.length > 0
                  ? ` · ${primary.feasibility.constraints.join(" · ")}`
                  : ""}
              </div>
            ) : null}
            {primary.feasibility?.calibration?.applied ? (
              <div className="task-reasons">
                Personal pace · {primary.feasibility.calibration.samples} reviewed attempts
              </div>
            ) : null}
            {primary.reasons.length > 0 ? (
              <div className="task-reasons">{primary.reasons.join(" · ")}</div>
            ) : null}
            <TaskValue task={primary} />
          </div>
          {supporting.length > 0 ? (
            <div className="mission-support">
              <span className="eyebrow">Compatible progress</span>
              <ul className="batch">
                {supporting.map((task) => (
                  <li key={task.id}>
                    {task.name}{" "}
                    <Badge kind={task.intent === "progress" ? "warn" : "live"}>
                      {task.intent === "progress" ? "progress" : "complete"}
                    </Badge>
                    {task.estimatedRaids && task.estimatedRaids > 1 ? (
                      <span className="task-reasons">~{task.estimatedRaids} raids</span>
                    ) : null}
                    {task.value ? (
                      <span className="task-reasons"> · utility {task.value.effortAdjusted.toFixed(2)}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {raid.alternatives.length > 0 ? (
            <details className="mission-alternatives">
              <summary>Why this raid · {raid.alternatives.length} alternatives</summary>
              {raid.alternatives.map((alternative) => (
                <div className="mission-alternative" key={alternative.map}>
                  <div>
                    <strong>{alternative.mapName}</strong>
                    <span>{alternative.tasks.map((task) => task.name).join(" · ")}</span>
                  </div>
                  <div className="mission-badges">
                    <Badge>{alternative.scoreDeltaPct}% lower utility</Badge>
                    <Badge>~{alternative.estimatedRaids} raid{alternative.estimatedRaids === 1 ? "" : "s"}</Badge>
                    {alternative.expectedRaidsSaved > 0 ? (
                      <Badge kind="live">chosen saves ~{alternative.expectedRaidsSaved}</Badge>
                    ) : null}
                  </div>
                </div>
              ))}
            </details>
          ) : null}
        </>
      ) : (
        <div className="task-reasons" style={{ marginTop: 10 }}>
          No batched tasks — XP / filler raid.
        </div>
      )}

      {raid.warnings.map((warning, i) => (
        <div
          key={i}
          className={`warning-box${warning.severity === "critical" ? " critical" : ""}`}
        >
          <div className="w-kind">{warning.kind || "foresight"}</div>
          {warningText(warning)}
        </div>
      ))}

      {raid.prep.length > 0 ? (
        <div className="prep-list">
          <div className="prep-title">Prep before this raid</div>
          {raid.prep.map((item) => (
            <PrepLine key={item.itemId} item={item} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function TonightsPlan(): ReactNode {
  const { api, plan, quartermaster, planFetchedAt, planStale, refreshPlan, horizon, setHorizon, pushToast } =
    useApp();
  const [refreshing, setRefreshing] = useState(false);
  const [changingCalibration, setChangingCalibration] = useState(false);
  const vm = buildPlanVM(plan, quartermaster, (key) => plan?.mapNames?.[key] ?? mapDisplayName(key));

  const doRefresh = async (): Promise<void> => {
    setRefreshing(true);
    try {
      await refreshPlan();
    } finally {
      setRefreshing(false);
    }
  };

  const setCalibration = async (enabled: boolean): Promise<void> => {
    setChangingCalibration(true);
    try {
      await api.post("/api/mission/calibration", { enabled });
      await refreshPlan();
      pushToast("info", enabled ? "Observed pace now informs feasibility estimates." : "Planner returned to baseline effort estimates.", "Mission calibration");
    } finally {
      setChangingCalibration(false);
    }
  };

  const mission = plan?.mission;

  return (
    <div>
      <div className="pagehead">
        <h2>Raid Route</h2>
        <span className="count">next {horizon} raids · replans after each</span>
      </div>
      <p className="sub">A rolling critical path toward your goals — replans live after every raid.</p>

      <div className="controls-row">
        <label>
          Horizon{" "}
          <input
            type="number"
            min={1}
            max={20}
            value={horizon}
            style={{ width: 64 }}
            onChange={(e) => setHorizon(Number(e.target.value))}
          />{" "}
          raids
        </label>
        <button onClick={() => void doRefresh()} disabled={refreshing}>
          {refreshing ? "Replanning…" : "Replan now"}
        </button>
        <div className="freshness">
          {planStale ? <span className="stale">STALE — raid ended, replanning…</span> : null}
          {planFetchedAt ? <span>plan from {timeAgo(planFetchedAt)}</span> : null}
          {vm?.hash ? <code>#{vm.hash.slice(0, 8)}</code> : null}
        </div>
      </div>

      {mission ? (
        <div className="card mission-calibration">
          <div>
            <span className="eyebrow">Personal mission model</span>
            <h3>{mission.calibrationEnabled ? "Observed pace enabled" : "Observed pace ready for review"}</h3>
            <p className="sub">
              {mission.evidence.reviewedPlannedRaids} of {mission.evidence.plannedRaids} planned raids reviewed ·
              applies only after {mission.minimumSamples} matching attempts. Unreviewed raids never count as misses.
            </p>
            <div className="mission-badges">
              <Badge kind={mission.evidence.planHitRate == null ? undefined : "live"}>
                Plan Hit Rate {mission.evidence.planHitRate == null ? "—" : `${Math.round(mission.evidence.planHitRate * 100)}%`}
              </Badge>
              <Badge>{mission.evidence.planHits} plan hit{mission.evidence.planHits === 1 ? "" : "s"}</Badge>
              {mission.evidence.lastReviewedAt ? (
                <Badge>evidence {timeAgo(Date.parse(mission.evidence.lastReviewedAt))}</Badge>
              ) : null}
            </div>
          </div>
          <button
            className={mission.calibrationEnabled ? "" : "primary"}
            disabled={changingCalibration}
            onClick={() => void setCalibration(!mission.calibrationEnabled)}
          >
            {changingCalibration
              ? "Updating…"
              : mission.calibrationEnabled
                ? "Use baseline pace"
                : "Use observed pace"}
          </button>
        </div>
      ) : null}

      {!vm ? (
        <Empty>
          No plan yet. Set goals in the <strong>Goals</strong> view (or check that the service is
          running on port 3141).
        </Empty>
      ) : (
        <>
          {vm.route ? (
            <div className="card route-receipt">
              <div className="review-head">
                <div>
                  <span className="eyebrow">Route receipt</span>
                  <h3>{vm.route.mapSequenceNames.join(" → ") || "No actionable route"}</h3>
                </div>
                <Badge kind="live">{vm.route.totalUtility.toFixed(2)} utility</Badge>
              </div>
              <div className="value-components">
                <span>Immediate horizon <strong>+{vm.route.immediateUtility.toFixed(2)}</strong></span>
                <span>Discounted follow-on <strong>+{vm.route.lookaheadUtility.toFixed(2)}</strong></span>
                <span>{vm.route.unlocks.reduce((sum, event) => sum + event.tasks.length, 0)} route unlocks</span>
              </div>
              {vm.route.unlocks.length > 0 ? (
                <div className="datalist is-pairs">
                  {vm.route.unlocks.map((event) => (
                    <div className="datalist-row" key={event.raidIndex}>
                      <span className="datalist-label">Raid {event.raidIndex} opens</span>
                      <span className="datalist-status">
                        {event.tasks.map((task) => task.name).join(", ")}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
              {vm.route.levelThresholds.length > 0 ? (
                <details className="mission-alternatives">
                  <summary>
                    {vm.route.levelThresholds.length} relevant level threshold
                    {vm.route.levelThresholds.length === 1 ? "" : "s"}
                  </summary>
                  <div className="datalist">
                    {vm.route.levelThresholds.map((threshold) => (
                      <div className="datalist-row" key={threshold.taskId}>
                        <span className="datalist-label">{threshold.name}</span>
                        <span className="datalist-value">Level {threshold.requiredLevel}</span>
                        <span
                          className={`datalist-status ${threshold.raidIndex ? "is-met" : "is-blocked"}`}
                        >
                          {threshold.raidIndex ? `cleared after raid ${threshold.raidIndex}` : "still blocked"}
                        </span>
                      </div>
                    ))}
                  </div>
                </details>
              ) : null}
              {vm.loyalty ? (
                <details className="mission-alternatives">
                  <summary>
                    Kappa loyalty · {vm.loyalty.perTrader.filter((t) => t.met).length}/{vm.loyalty.perTrader.length}{" "}
                    traders at LL4 {vm.loyalty.fence.met ? "· Fence ready" : "· Fence lagging"}
                  </summary>
                  <div className="datalist">
                    {vm.loyalty.perTrader.map((target) => (
                      <div className="datalist-row" key={target.trader}>
                        <span className="datalist-label">{target.name}</span>
                        <span className="datalist-value">
                          {target.reputation.toFixed(2)} / {target.targetReputation.toFixed(2)} rep
                        </span>
                        <span className={`datalist-status ${target.met ? "is-met" : "is-pending"}`}>
                          {target.met
                            ? target.projectedRaid
                              ? `LL4 after raid ${target.projectedRaid}`
                              : "LL4 ready"
                            : `needs level ${target.requiredPlayerLevel} · beyond horizon`}
                        </span>
                      </div>
                    ))}
                    <div className="datalist-row">
                      <span className="datalist-label">{vm.loyalty.fence.name}</span>
                      <span className="datalist-value">
                        {vm.loyalty.fence.reputation.toFixed(1)} / {vm.loyalty.fence.targetReputation.toFixed(1)} karma
                      </span>
                      <span
                        className={`datalist-status ${vm.loyalty.fence.met ? "is-met" : "is-blocked"}`}
                      >
                        {vm.loyalty.fence.met ? "ready" : "raise in scav raids — not plannable"}
                      </span>
                    </div>
                  </div>
                </details>
              ) : null}
            </div>
          ) : null}

          {vm.freeTasks.length > 0 ? (
            <div className="free-strip">
              <span className="label">Free before you queue</span>
              {vm.freeTasks.map((task) => (
                <span key={task.id} className="chip">
                  {task.name}
                </span>
              ))}
            </div>
          ) : null}

          {vm.levelStalls.length > 0 ? (
            <div className="free-strip">
              <span className="label">Level gates ahead</span>
              {vm.levelStalls.map((stall) => (
                <span key={stall.taskId} className="chip">
                  {stall.name} @ lvl {stall.requiredLevel}
                </span>
              ))}
            </div>
          ) : null}

          {vm.raids[0] ? <CoachBriefing raidIndex={vm.raids[0].index} /> : null}

          <div className="card-grid">
            {vm.raids.map((raid) => (
              <RaidCard key={raid.index} raid={raid} />
            ))}
          </div>

          {vm.raids.length === 0 ? (
            <Empty>
              Plan is empty — {vm.remainingGoalTasks} goal task(s) remain but none are currently
              actionable. Check level gates and trader levels.
            </Empty>
          ) : (
            <p className="sub" style={{ marginTop: 14 }}>
              {vm.remainingGoalTasks} of {vm.goalTaskCount} goal tasks remaining · plan reaches
              level {vm.reachedLevel}
            </p>
          )}
        </>
      )}
    </div>
  );
}
