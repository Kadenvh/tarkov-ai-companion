export const LEGACY_TARKOV_ADS_RATIO = 1.42;
export const ESTIMATED_ADS_FOV_REDUCTION = 15;

export interface SensitivityEstimateInput {
  hipfire: number;
  verticalFov: number;
  width: number;
  height: number;
}

export interface SensitivityEstimate {
  aspectRatio: number;
  hipHorizontalFov: number;
  adsVerticalFov: number;
  adsHorizontalFov: number;
  centerProjectionScale: number;
  inverseProjectionRatio: number;
  legacyAdsEstimate: number;
  inverseProjectionEstimate: number;
}

export interface CalibrationSummary {
  meanCmPer360: number;
  standardDeviation: number;
  coefficientOfVariationPct: number;
  sampleCount: number;
}

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;
const toDegrees = (radians: number): number => (radians * 180) / Math.PI;

export function verticalToHorizontalFov(verticalFov: number, aspectRatio: number): number {
  const halfVertical = Math.tan(toRadians(verticalFov) / 2);
  return toDegrees(2 * Math.atan(halfVertical * aspectRatio));
}

export function estimateAdsVerticalFov(verticalFov: number): number {
  return verticalFov - ESTIMATED_ADS_FOV_REDUCTION;
}

export function getCenterProjectionScale(sourceFov: number, targetFov: number): number {
  return Math.tan(toRadians(targetFov) / 2) / Math.tan(toRadians(sourceFov) / 2);
}

export function estimateTarkovSensitivity(input: SensitivityEstimateInput): SensitivityEstimate | null {
  const { hipfire, verticalFov, width, height } = input;
  if (hipfire <= 0 || verticalFov <= 15 || verticalFov >= 180 || width <= 0 || height <= 0) return null;

  const aspectRatio = width / height;
  const adsVerticalFov = estimateAdsVerticalFov(verticalFov);
  const centerProjectionScale = getCenterProjectionScale(verticalFov, adsVerticalFov);

  return {
    aspectRatio,
    hipHorizontalFov: verticalToHorizontalFov(verticalFov, aspectRatio),
    adsVerticalFov,
    adsHorizontalFov: verticalToHorizontalFov(adsVerticalFov, aspectRatio),
    centerProjectionScale,
    inverseProjectionRatio: 1 / centerProjectionScale,
    legacyAdsEstimate: hipfire * LEGACY_TARKOV_ADS_RATIO,
    inverseProjectionEstimate: hipfire / centerProjectionScale,
  };
}

export function calculateCmPer360(distanceCm: number, rotationDegrees: number): number | null {
  if (distanceCm <= 0 || rotationDegrees <= 0) return null;
  return (distanceCm * 360) / rotationDegrees;
}

export function summarizeCalibration(values: number[]): CalibrationSummary | null {
  const usable = values.filter((value) => Number.isFinite(value) && value > 0);
  if (usable.length === 0) return null;

  const meanCmPer360 = usable.reduce((sum, value) => sum + value, 0) / usable.length;
  const variance = usable.reduce((sum, value) => sum + (value - meanCmPer360) ** 2, 0) / usable.length;
  const standardDeviation = Math.sqrt(variance);

  return {
    meanCmPer360,
    standardDeviation,
    coefficientOfVariationPct: (standardDeviation / meanCmPer360) * 100,
    sampleCount: usable.length,
  };
}

export function calculateMatchedSensitivity(
  currentSensitivity: number,
  measuredCmPer360: number,
  referenceCmPer360: number,
): number | null {
  if (currentSensitivity <= 0 || measuredCmPer360 <= 0 || referenceCmPer360 <= 0) return null;
  return currentSensitivity * (measuredCmPer360 / referenceCmPer360);
}
