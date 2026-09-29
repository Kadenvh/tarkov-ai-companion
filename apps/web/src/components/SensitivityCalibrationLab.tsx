import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  calculateCmPer360,
  calculateMatchedSensitivity,
  summarizeCalibration,
  type CalibrationSummary,
} from "../lib/sensitivity";

const STORAGE_KEY = "tac:sensitivity-calibration:v1";

interface Trial {
  id: string;
  distanceCm: number;
  rotationDegrees: number;
  cmPer360: number;
}

interface CalibrationState {
  build: string;
  dpi: number;
  gear: string;
  targetMode: "ads" | "optic";
  targetLabel: string;
  targetSensitivity: number;
  notes: string;
  referenceTrials: Trial[];
  targetTrials: Trial[];
  updatedAt: string;
}

interface Props {
  hipfire: number;
  ads?: number;
  optic?: number;
  verticalFov: number;
  width: number;
  height: number;
}

const decimal = (value: number, places = 3): string => value.toFixed(places).replace(/0+$/, "").replace(/\.$/, "");

function createState(props: Props): CalibrationState {
  return {
    build: "",
    dpi: 800,
    gear: "Naked / reference kit",
    targetMode: "ads",
    targetLabel: "Iron sights or reflex",
    targetSensitivity: props.ads ?? props.hipfire,
    notes: "",
    referenceTrials: [],
    targetTrials: [],
    updatedAt: new Date().toISOString(),
  };
}

function loadState(props: Props): CalibrationState {
  if (typeof window === "undefined") return createState(props);
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<CalibrationState> | null;
    if (!parsed || !Array.isArray(parsed.referenceTrials) || !Array.isArray(parsed.targetTrials)) return createState(props);
    return { ...createState(props), ...parsed };
  } catch {
    return createState(props);
  }
}

function saveState(state: CalibrationState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Local persistence is optional in browser privacy modes.
  }
}

function TrialSummary({ summary }: { summary: CalibrationSummary | null }): ReactNode {
  if (!summary) return <p className="sub">No valid trials yet.</p>;
  const quality = summary.sampleCount < 3 ? "Need at least 3 trials" : summary.coefficientOfVariationPct <= 3 ? "Repeatable" : "High variation";
  return (
    <div className="calibration-summary">
      <strong>{decimal(summary.meanCmPer360)} cm/360</strong>
      <span>σ {decimal(summary.standardDeviation)} · CV {decimal(summary.coefficientOfVariationPct, 1)}%</span>
      <span>{summary.sampleCount} trial{summary.sampleCount === 1 ? "" : "s"} · {quality}</span>
    </div>
  );
}

function TrialSeries({ title, trials, onChange }: {
  title: string;
  trials: Trial[];
  onChange: (trials: Trial[]) => void;
}): ReactNode {
  const [distanceCm, setDistanceCm] = useState(20);
  const [rotationDegrees, setRotationDegrees] = useState(180);
  const calculated = calculateCmPer360(distanceCm, rotationDegrees);

  const addTrial = () => {
    if (calculated === null) return;
    onChange([...trials, { id: crypto.randomUUID(), distanceCm, rotationDegrees, cmPer360: calculated }]);
  };

  return (
    <section className="calibration-series">
      <h5>{title}</h5>
      <div className="calibration-trial-inputs">
        <label>Travel (cm)<input type="number" min="0.1" step="0.1" value={distanceCm} onChange={(event) => setDistanceCm(Number(event.target.value))} /></label>
        <label>Rotation (degrees)<input type="number" min="1" step="1" value={rotationDegrees} onChange={(event) => setRotationDegrees(Number(event.target.value))} /></label>
        <button type="button" onClick={addTrial} disabled={calculated === null}>Add {calculated === null ? "trial" : `${decimal(calculated)} cm/360`}</button>
      </div>
      <TrialSummary summary={summarizeCalibration(trials.map((trial) => trial.cmPer360))} />
      {trials.length > 0 ? (
        <div className="calibration-trials">
          {trials.map((trial, index) => (
            <span key={trial.id}>
              #{index + 1} {decimal(trial.distanceCm)} cm / {decimal(trial.rotationDegrees, 1)}° → {decimal(trial.cmPer360)} cm/360
              <button type="button" aria-label={`Remove trial ${index + 1}`} onClick={() => onChange(trials.filter((item) => item.id !== trial.id))}>×</button>
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function SensitivityCalibrationLab(props: Props): ReactNode {
  const [state, setState] = useState<CalibrationState>(() => loadState(props));
  const reference = useMemo(() => summarizeCalibration(state.referenceTrials.map((trial) => trial.cmPer360)), [state.referenceTrials]);
  const target = useMemo(() => summarizeCalibration(state.targetTrials.map((trial) => trial.cmPer360)), [state.targetTrials]);
  const matched = reference && target
    ? calculateMatchedSensitivity(state.targetSensitivity, target.meanCmPer360, reference.meanCmPer360)
    : null;

  useEffect(() => saveState({ ...state, updatedAt: new Date().toISOString() }), [state]);

  const update = <K extends keyof CalibrationState>(key: K, value: CalibrationState[K]) => {
    setState((current) => ({ ...current, [key]: value }));
  };

  const reset = () => {
    if (window.confirm("Clear this locally stored calibration session?")) setState(createState(props));
  };

  const setTargetMode = (targetMode: "ads" | "optic") => {
    const targetSensitivity = targetMode === "ads" ? props.ads : props.optic;
    setState((current) => ({
      ...current,
      targetMode,
      targetSensitivity: current.targetTrials.length === 0 ? targetSensitivity ?? props.hipfire : current.targetSensitivity,
    }));
  };

  return (
    <details className="sensitivity-calibration">
      <summary>Run a measured current-build calibration</summary>
      <p className="sub">
        Move the mouse a measured distance, record the camera rotation, and repeat in both states. Use the same start point, direction, posture, stamina, and loadout.
      </p>
      <div className="calibration-context">
        <label>EFT build<input value={state.build} placeholder="e.g. 1.1.0.1.46777" onChange={(event) => update("build", event.target.value)} /></label>
        <label>DPI<input type="number" min="1" value={state.dpi} onChange={(event) => update("dpi", Number(event.target.value))} /></label>
        <label>Gear / state<input value={state.gear} onChange={(event) => update("gear", event.target.value)} /></label>
        <label>Comparison<select value={state.targetMode} onChange={(event) => setTargetMode(event.target.value as "ads" | "optic")}><option value="ads">ADS</option><option value="optic">Optic</option></select></label>
        <label>Optic / context<input value={state.targetLabel} onChange={(event) => update("targetLabel", event.target.value)} /></label>
        <label>Current comparison sensitivity<input type="number" min="0.001" step="0.001" value={state.targetSensitivity} onChange={(event) => update("targetSensitivity", Number(event.target.value))} /></label>
      </div>
      <p className="calibration-context-line">
        Reference: hip {props.hipfire} · FOV {props.verticalFov}v · {props.width}×{props.height} · target {state.targetLabel}
      </p>
      <div className="calibration-series-grid">
        <TrialSeries title="Reference hipfire" trials={state.referenceTrials} onChange={(trials) => update("referenceTrials", trials)} />
        <TrialSeries title={`${state.targetMode === "ads" ? "ADS" : "Optic"} comparison`} trials={state.targetTrials} onChange={(trials) => update("targetTrials", trials)} />
      </div>
      <div className="calibration-conclusion">
        <span>Measured candidate</span>
        <strong>{matched === null ? "Add both trial series" : `${decimal(matched)} ${state.targetMode} sensitivity`}</strong>
        <small>Candidate = current comparison sensitivity × measured comparison cm/360 ÷ reference cm/360.</small>
        {reference && target && (reference.sampleCount < 3 || target.sampleCount < 3) ? <small className="danger-text">Collect at least three trials in each series before using this value.</small> : null}
      </div>
      <label className="calibration-notes">Notes<textarea rows={3} value={state.notes} onChange={(event) => update("notes", event.target.value)} /></label>
      <div className="calibration-footer">
        <small>Saved locally in this Companion browser profile.</small>
        <button type="button" onClick={reset}>Clear session</button>
      </div>
    </details>
  );
}
