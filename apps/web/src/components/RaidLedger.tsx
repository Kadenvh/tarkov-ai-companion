import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useApp } from "../store";
import { mapDisplayName } from "../lib/maps";
import {
  filterObservations,
  ledgerCsv,
  needsReview,
  summarizeLedger,
  type ReviewFilter,
} from "../lib/ledger";
import { Badge, Empty } from "./common";
import type { LedgerResponse, RaidAnnotation, RaidObservation } from "../api/types";

export type ReviewDraft = Omit<RaidAnnotation, "updatedAt"> & {
  outcome: RaidObservation["outcome"];
  durationSec: number | null;
};

function draftFor(raid: RaidObservation): ReviewDraft {
  return {
    outcome: raid.outcome,
    raidXp: raid.annotation?.raidXp ?? null,
    durationSec: raid.durationSec,
    notes: raid.annotation?.notes ?? null,
    tags: raid.annotation?.tags ?? [],
    objectivesAdvanced: raid.annotation?.objectivesAdvanced ?? [],
  };
}

function percent(ratio: number | null): string {
  return ratio === null ? "—" : `${Math.round(ratio * 100)}%`;
}

function download(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

function SummaryStrip({ observations }: { observations: RaidObservation[] }): ReactNode {
  const summary = summarizeLedger(observations);
  const metrics = [
    ["Last 7 days", String(summary.recent7d), "completed raids"],
    ["Review backlog", String(summary.backlog), "missing outcome or review"],
    ["Survival", percent(summary.decidedSurvivalRate), `${summary.decidedOutcomes} decided outcome${summary.decidedOutcomes === 1 ? "" : "s"}`],
    ["Typical raid", summary.averageDurationMin === null ? "—" : `${summary.averageDurationMin}m`, "mean duration"],
    ["Quest evidence", percent(summary.objectiveEvidenceRate), "completed raids"],
  ];
  return (
    <div className="ledger-summary">
      {metrics.map(([label, value, detail]) => (
        <div className="ledger-metric" key={label}>
          <span className="eyebrow">{label}</span>
          <strong>{value}</strong>
          <span className="dim">{detail}</span>
        </div>
      ))}
    </div>
  );
}

function CaptureHealth({ ledger }: { ledger: LedgerResponse }): ReactNode {
  const { coverage } = ledger;
  const completed = Math.max(1, coverage.completedRaids);
  const rows = [
    { label: "Raid lifecycle", value: coverage.withCompleteLifecycle, tone: coverage.withCompleteLifecycle === coverage.completedRaids ? "live" as const : "warn" as const, detail: "map, queue, start, end, duration" },
    { label: "Quest events", value: coverage.withQuestEvidence, tone: coverage.withQuestEvidence ? "live" as const : "warn" as const, detail: "automatic from HERO logs" },
    { label: "Outcomes", value: coverage.decidedOutcomes, tone: coverage.decidedOutcomes ? "live" as const : "warn" as const, detail: "manual until results OCR" },
    { label: "Reviews", value: coverage.annotated, tone: coverage.annotated ? "live" as const : "warn" as const, detail: "outcome, XP, objectives, tags, notes" },
    { label: "Positions", value: coverage.withPositions, tone: coverage.withPositions ? "live" as const : "warn" as const, detail: "requires screenshot position evidence" },
    { label: "Performance", value: coverage.withPerformance, tone: coverage.withPerformance ? "live" as const : "warn" as const, detail: "requires per-raid telemetry samples" },
  ];
  return (
    <div className="card ledger-health">
      <div className="review-head">
        <div><span className="eyebrow">Data quality</span><h3>Capture health</h3></div>
        {coverage.incompleteRaids ? <Badge kind="warn">{coverage.incompleteRaids} incomplete records</Badge> : <Badge kind="live">stable grain</Badge>}
      </div>
      <div className="ledger-health-grid">
        {rows.map((row) => (
          <div className="ledger-health-row" key={row.label}>
            <Badge kind={row.tone}>{Math.round(row.value / completed * 100)}%</Badge>
            <span><strong>{row.label}</strong><small>{row.detail}</small></span>
          </div>
        ))}
      </div>
    </div>
  );
}

function OutcomeButtons({ draft, setDraft }: { draft: ReviewDraft; setDraft: (draft: ReviewDraft) => void }): ReactNode {
  return (
    <div className="review-outcome" aria-label="Record raid outcome">
      <span className="sub">Outcome</span>
      {(["survived", "died", "unknown"] as const).map((outcome) => (
        <button type="button" className={draft.outcome === outcome ? "primary" : ""} key={outcome}
          onClick={() => setDraft({ ...draft, outcome })}>
          {outcome === "survived" ? "Survived" : outcome === "died" ? "Died" : "Unknown"}
        </button>
      ))}
    </div>
  );
}

function ObjectiveChecklist({ raid, draft, setDraft }: { raid: RaidObservation; draft: ReviewDraft; setDraft: (draft: ReviewDraft) => void }): ReactNode {
  const targets = (raid.plan?.tasks.flatMap((task) => task.targets.map((target) => ({ ...target, task: task.name }))) ?? [])
    .filter((target, index, all) => all.findIndex((candidate) => candidate.objectiveId === target.objectiveId) === index);
  if (targets.length === 0) {
    return <div className="ledger-wide objective-empty"><span className="eyebrow">Expected objectives</span><span className="dim">No map-relevant planned objectives were captured for this raid.</span></div>;
  }
  return (
    <fieldset className="ledger-wide ledger-objectives">
      <legend>✦ {raid.map ? mapDisplayName(raid.map) : "Map"} objectives — check what advanced</legend>
      {targets.map((target) => {
        const checked = draft.objectivesAdvanced.includes(target.objectiveId);
        return <label key={target.objectiveId}><input type="checkbox" checked={checked} onChange={() => setDraft({
          ...draft,
          objectivesAdvanced: checked
            ? draft.objectivesAdvanced.filter((id) => id !== target.objectiveId)
            : [...draft.objectivesAdvanced, target.objectiveId],
        })} /><span><strong>{target.description}</strong><small>{target.task} · expected {target.current}/{target.target}</small></span></label>;
      })}
    </fieldset>
  );
}

export function RaidReviewForm({ raid, knownTags, saving, onSave }: { raid: RaidObservation; knownTags: string[]; saving: boolean; onSave: (draft: ReviewDraft) => Promise<void> }): ReactNode {
  const [draft, setDraft] = useState<ReviewDraft>(() => draftFor(raid));
  useEffect(() => setDraft(draftFor(raid)), [raid]);
  const set = <K extends keyof ReviewDraft>(key: K, value: ReviewDraft[K]): void => setDraft((current) => ({ ...current, [key]: value }));
  const submit = (event: FormEvent): void => { event.preventDefault(); void onSave(draft); };
  return (
    <form className="ledger-review" onSubmit={submit}>
      <div className="ledger-review-head">
        <div><span className="eyebrow">Review raid #{raid.id}</span><h3>{raid.map ? mapDisplayName(raid.map) : "Unknown map"}</h3>
          <span className="dim">{raid.endedAt ? new Date(raid.endedAt).toLocaleString() : "Raid still active"}</span></div>
        <Badge kind={needsReview(raid) ? "warn" : "live"}>{needsReview(raid) ? "needs review" : "reviewed"}</Badge>
      </div>
      <OutcomeButtons draft={draft} setDraft={setDraft} />
      <div className="ledger-fields">
        <label>Raid XP<input type="number" min={0} max={10000000} value={draft.raidXp ?? ""} placeholder="Optional" onChange={(event) => set("raidXp", event.target.value ? Number(event.target.value) : null)} /></label>
        <label>Raid duration (minutes)<input type="number" min={0} max={1440} step="0.1" value={draft.durationSec == null ? "" : Number((draft.durationSec / 60).toFixed(1))} placeholder="Unknown" onChange={(event) => set("durationSec", event.target.value ? Number(event.target.value) * 60 : null)} /></label>
        <ObjectiveChecklist raid={raid} draft={draft} setDraft={setDraft} />
        <div className="ledger-wide"><span className="sub">Tags · optional</span><div className="tag-picker">{knownTags.map((tag) => <button type="button" className={draft.tags.includes(tag) ? "primary" : ""} key={tag} onClick={() => set("tags", draft.tags.includes(tag) ? draft.tags.filter((value) => value !== tag) : [...draft.tags, tag].slice(0, 20))}>{tag}</button>)}</div><input value={draft.tags.join(", ")} placeholder="Select existing tags or type a new one" onChange={(event) => set("tags", event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean).slice(0, 20))} /></div>
        <label className="ledger-wide">Notes · optional<textarea rows={3} value={draft.notes ?? ""} placeholder="What should the Coach remember for the next similar raid?" onChange={(event) => set("notes", event.target.value || null)} /></label>
      </div>
      <div className="ledger-actions"><button className="primary" disabled={saving}>{saving ? "Saving…" : "Save review"}</button></div>
    </form>
  );
}

export function CompactRaidReview(): ReactNode {
  const { api, pushToast, raidBanner } = useApp();
  const [ledger, setLedger] = useState<LedgerResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const load = useCallback(
    () => api.get<LedgerResponse>("/api/ledger", { limit: 25 }).then(setLedger).catch(() => undefined),
    [api],
  );

  useEffect(() => { void load(); }, [load, raidBanner?.at]);

  const raid = ledger?.observations.find((observation) => observation.endedAt !== null) ?? null;
  if (!raid || !ledger) return null;

  const save = async (draft: ReviewDraft): Promise<void> => {
    setSaving(true);
    try {
      await api.put(`/api/ledger/${raid.id}/review`, draft);
      await load();
      window.dispatchEvent(new Event("tac:review-saved"));
      pushToast("info", `Raid #${raid.id} saved to the longitudinal model.`, "Review complete");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card compact-review">
      <RaidReviewForm raid={raid} knownTags={ledger.tags ?? []} saving={saving} onSave={save} />
    </div>
  );
}

function EvidenceBadges({ raid }: { raid: RaidObservation }): ReactNode {
  return (
    <div className="ledger-evidence">
      <Badge>{raid.evidence.questEvents} quest</Badge>
      <Badge>{raid.evidence.positions} pos</Badge>
      <Badge>{raid.evidence.perfSamples} perf</Badge>
      {raid.plan ? <Badge kind="live">plan</Badge> : null}
    </div>
  );
}

function RaidHistoryRow({ raid, isSelected, onSelect }: {
  raid: RaidObservation;
  isSelected: boolean;
  onSelect: (raid: RaidObservation) => void;
}): ReactNode {
  const timestamp = raid.endedAt ?? raid.startedAt ?? raid.queuedAt;
  const isComplete = raid.endedAt !== null;
  const outcomeKind = raid.outcome === "survived" ? "live" : raid.outcome === "died" ? "down" : "warn";
  return (
    <tr className={isSelected ? "selected" : ""}>
      <td>
        <strong>{raid.map ? mapDisplayName(raid.map) : "Unknown"}</strong>
        <div className="dim">{timestamp ? new Date(timestamp).toLocaleString() : "No timestamp"}</div>
      </td>
      <td><Badge kind={outcomeKind}>{isComplete ? raid.outcome : "incomplete"}</Badge></td>
      <td>
        {raid.annotation ? <span>{raid.annotation.raidXp == null ? "reviewed" : `${raid.annotation.raidXp.toLocaleString()} XP`}</span> : <span className="dim">{isComplete ? "unreviewed" : "capture ended without a close signal"}</span>}
        <div className="dim">
          {raid.annotation?.objectivesAdvanced.length ? `${raid.annotation.objectivesAdvanced.length} objective${raid.annotation.objectivesAdvanced.length === 1 ? "" : "s"}` : ""}
        </div>
      </td>
      <td><EvidenceBadges raid={raid} /></td>
      <td>
        {isComplete
          ? <button onClick={() => onSelect(raid)}>{isSelected ? "Selected" : "Review"}</button>
          : <Badge kind="warn">preserved</Badge>}
      </td>
    </tr>
  );
}

function History({ observations, selectedId, onSelect }: { observations: RaidObservation[]; selectedId: number; onSelect: (raid: RaidObservation) => void }): ReactNode {
  if (!observations.length) return <Empty>No raids match these filters.</Empty>;
  return (
    <div className="table-scroll">
      <table className="data ledger-table">
        <thead><tr><th>Raid</th><th>Outcome</th><th>Review</th><th>Evidence</th><th /></tr></thead>
        <tbody>
          {observations.map((raid) => (
            <RaidHistoryRow raid={raid} isSelected={raid.id === selectedId} onSelect={onSelect} key={raid.id} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RaidLedger(): ReactNode {
  const { api, pushToast, raidBanner } = useApp();
  const [ledger, setLedger] = useState<LedgerResponse | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [filter, setFilter] = useState<ReviewFilter>("backlog");
  const [map, setMap] = useState("");
  const [query, setQuery] = useState("");
  const [historyLimit, setHistoryLimit] = useState(25);
  const [saving, setSaving] = useState(false);
  const load = useCallback(() => api.get<LedgerResponse>("/api/ledger", { limit: 500 })
    .then((response) => {
      setLedger(response);
      setSelectedId((current) => {
        if (current && response.observations.some((raid) => raid.id === current)) return current;
        return response.observations.find(needsReview)?.id
          ?? response.observations.find((raid) => raid.endedAt)?.id
          ?? null;
      });
    })
    .catch(() => undefined), [api]);
  useEffect(() => { void load(); }, [load, raidBanner?.at]);
  useEffect(() => { const refresh = (): void => { void load(); }; window.addEventListener("tac:reconciled", refresh); return () => window.removeEventListener("tac:reconciled", refresh); }, [load]);
  useEffect(() => setHistoryLimit(25), [filter, map, query]);

  const selected = ledger?.observations.find((raid) => raid.id === selectedId && raid.endedAt) ?? null;
  const maps = useMemo(() => [...new Set((ledger?.observations ?? []).flatMap((raid) => raid.map ? [raid.map] : []))].sort(), [ledger]);
  const visible = useMemo(() => filterObservations(ledger?.observations ?? [], { filter, map, query }), [ledger, filter, map, query]);
  const shown = visible.slice(0, historyLimit);
  const save = async (draft: ReviewDraft): Promise<void> => {
    if (!selected) return;
    setSaving(true);
    try {
      await api.put(`/api/ledger/${selected.id}/review`, draft);
      await load();
      window.dispatchEvent(new Event("tac:review-saved"));
      pushToast("info", `Raid #${selected.id} saved to the longitudinal model.`, "Review complete");
    } finally { setSaving(false); }
  };
  if (!ledger) return null;
  if (!ledger.observations.length) return <Empty>No raid observations yet. Sync logs after a raid to populate the Ledger.</Empty>;
  const exportJson = (): void => download(`tac-raid-ledger-${new Date().toISOString().slice(0,10)}.json`, JSON.stringify(ledger, null, 2), "application/json");
  const exportCsv = (): void => download(`tac-raid-ledger-${new Date().toISOString().slice(0,10)}.csv`, ledgerCsv(ledger.observations), "text/csv");
  return <section className="ledger-section" id="raid-ledger">
    <div className="pagehead ledger-title"><h2>Raid Ledger</h2><span className="count">schema v{ledger.schemaVersion} · {ledger.coverage.raids} raids</span></div>
    <p className="sub">The personal evidence layer: review the backlog, compare expected objectives with actual progress, and preserve portable data.</p>
    <SummaryStrip observations={ledger.observations} />
    <CaptureHealth ledger={ledger} />
    {selected ? <div className="card"><RaidReviewForm raid={selected} knownTags={ledger.tags ?? []} saving={saving} onSave={save} /></div> : null}
    <div className="card ledger-history">
      <div className="review-head"><div><span className="eyebrow">Longitudinal record</span><h3>Review queue & history</h3></div><div className="ledger-export"><button onClick={exportCsv}>Export CSV</button><button onClick={exportJson}>Backup JSON</button></div></div>
      <div className="ledger-filters"><select value={filter} onChange={(event) => setFilter(event.target.value as ReviewFilter)}><option value="backlog">Needs review</option><option value="reviewed">Reviewed</option><option value="all">All completed</option><option value="incomplete">Incomplete captures</option></select><select value={map} onChange={(event) => setMap(event.target.value)}><option value="">All maps</option>{maps.map((key) => <option value={key} key={key}>{mapDisplayName(key)}</option>)}</select><input value={query} placeholder="Search tag or notes" onChange={(event) => setQuery(event.target.value)} /><Badge>{shown.length} of {visible.length}</Badge></div>
      <History observations={shown} selectedId={selectedId ?? -1} onSelect={(raid) => { setSelectedId(raid.id); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
      {shown.length < visible.length ? (
        <button className="ledger-more" onClick={() => setHistoryLimit((current) => current + 25)}>
          Show 25 more
        </button>
      ) : null}
    </div>
  </section>;
}
