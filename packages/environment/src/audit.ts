/**
 * @tier T0 (pure data + diffing; nothing here touches disk).
 *
 * Coach **Config Audit** + raw sensitivity readout (M-coach).
 *
 * The audit surfaces where the player's live EFT config diverges from the
 * competitive-meta reference (`META_PROFILE` in profiles.ts). It BUILDS ON the
 * existing `diffSettings` engine — every finding is "current ≠ meta target" —
 * and layers a severity + the on-meta green-check confirmations on top.
 *
 * `META_PROFILE` encodes no mouse key. Sensitivity values are reported without
 * classifying any community coefficient as a confirmed target.
 */
import type { EftSettings, SettingValue } from "./eft-settings.js";
import { getSetting } from "./eft-settings.js";
import { META_PROFILE, diffSettings } from "./profiles.js";

export type AuditSeverity = "high" | "medium" | "low";

/** Severity per meta-divergence key — drives sort order + the UI badge tone. */
const SEVERITY: Record<string, AuditSeverity> = {
  "Graphics.SSR": "high",
  "PostFx.Clarity": "high",
  "Graphics.ChromaticAberrations": "medium",
  "PostFx.Brightness": "medium",
  "Sound.MusicVolume": "medium",
  "PostFx.Intensity": "low",
};

const SEVERITY_RANK: Record<AuditSeverity, number> = { high: 0, medium: 1, low: 2 };

export interface AuditFinding {
  key: string;
  current: SettingValue | undefined;
  recommended: SettingValue;
  why: string;
  severity: AuditSeverity;
}

export interface AuditConfirmation {
  key: string;
  label: string;
  current: SettingValue;
  why: string;
}

interface ConfirmationSpec {
  key: string;
  label: string;
  why: string;
  ok: (v: SettingValue) => boolean;
}

/**
 * On-meta confirmations — settings the player already has right, shown as green
 * checks. A spec only produces a check when its key is present AND passes; a
 * missing or off-meta value simply omits the check (degrades gracefully, never
 * a false "wrong").
 */
const CONFIRMATIONS: ConfirmationSpec[] = [
  {
    key: "Game.FieldOfView",
    label: "FOV in meta range",
    why: "60–75 is the competitive sweet spot — you're inside it.",
    ok: (v) => typeof v === "number" && v >= 60 && v <= 75,
  },
  {
    key: "Game.HeadBobbing",
    label: "Head-bob low",
    why: "Low head-bob keeps your sight picture steady while moving.",
    ok: (v) => typeof v === "number" && v <= 0.3,
  },
  {
    key: "PostFx.Saturation",
    label: "Saturation neutral",
    why: "Neutral saturation stops gear/skin blending into foliage.",
    ok: (v) => v === 0,
  },
  {
    key: "Graphics.ShadowsQuality",
    label: "Shadows low",
    why: "Low shadows still render player shadows without the ultra frame cost.",
    ok: (v) => typeof v === "number" && v <= 1,
  },
  {
    key: "Graphics.AntiAliasing",
    label: "TAA",
    why: "TAA resolves foliage shimmer that hides movement — the meta standard.",
    ok: (v) => typeof v === "string" && v.startsWith("TAA"),
  },
  {
    key: "Graphics.NVidiaReflex",
    label: "Reflex On",
    why: "Reflex trims render-queue latency at no visual cost.",
    ok: (v) => v === "On",
  },
  {
    key: "Graphics.VSync",
    label: "VSync Off",
    why: "VSync off removes a frame of input latency.",
    ok: (v) => v === false,
  },
  {
    key: "Graphics.DLSSMode",
    label: "DLSS Off",
    why: "Native res avoids DLSS ghosting on fast-moving targets.",
    ok: (v) => v === "Off",
  },
  {
    key: "Graphics.FSR2Mode",
    label: "FSR Off",
    why: "Native res avoids FSR upscaling artifacts on edges.",
    ok: (v) => v === "Off",
  },
];

export interface SensitivityReadout {
  /** Control.MouseSensitivity — hipfire. */
  hipfire?: number;
  /** Control.MouseAimingSensitivity — ADS coefficient. */
  ads?: number;
  /** Control.OpticSensitivity — scoped. */
  optic?: number;
  /** Game.FieldOfView — Tarkov vertical FOV. */
  baseFov?: number;
  /** ads / hipfire, when both are known. */
  ratio?: number;
}

function numOf(v: SettingValue | undefined): number | undefined {
  return typeof v === "number" ? v : undefined;
}

/** Read raw mouse sensitivity and FOV values without inferring a match model. */
export function readSensitivity(settings: EftSettings): SensitivityReadout {
  const hipfire = numOf(getSetting(settings, "Control.MouseSensitivity"));
  const ads = numOf(getSetting(settings, "Control.MouseAimingSensitivity"));
  const optic = numOf(getSetting(settings, "Control.OpticSensitivity"));
  const baseFov = numOf(getSetting(settings, "Game.FieldOfView"));
  const out: SensitivityReadout = {};
  if (hipfire !== undefined) out.hipfire = hipfire;
  if (ads !== undefined) out.ads = ads;
  if (optic !== undefined) out.optic = optic;
  if (baseFov !== undefined) out.baseFov = baseFov;
  if (hipfire !== undefined && ads !== undefined) {
    if (hipfire > 0) out.ratio = ads / hipfire;
  }
  return out;
}

// ---------------------------------------------------------------- audit

export interface AuditResult {
  /** Meta divergences, prioritized high → low severity. */
  findings: AuditFinding[];
  /** On-meta green checks. */
  confirmations: AuditConfirmation[];
  sensitivity: SensitivityReadout;
}

/**
 * Audit the live config against the competitive-meta reference. Everything
 * degrades gracefully: `diffSettings` skips keys whose file is missing, and
 * confirmations/sensitivity simply drop absent keys — a partial read yields a
 * partial (never crashing) audit.
 */
export function auditConfig(settings: EftSettings): AuditResult {
  const findings: AuditFinding[] = diffSettings(settings, META_PROFILE)
    .map((d) => ({
      key: d.key,
      current: d.current,
      recommended: d.recommended,
      why: d.why,
      severity: SEVERITY[d.key] ?? "low",
    }))
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);

  const confirmations: AuditConfirmation[] = [];
  for (const spec of CONFIRMATIONS) {
    const v = getSetting(settings, spec.key);
    if (v !== undefined && spec.ok(v)) {
      confirmations.push({ key: spec.key, label: spec.label, current: v, why: spec.why });
    }
  }

  // ADS reconciliation: a 1.42× ADS is intentional 1:1, so it is a green check,
  // never a finding (and META_PROFILE structurally omits the mouse key anyway).
  const sensitivity = readSensitivity(settings);
  return { findings, confirmations, sensitivity };
}
