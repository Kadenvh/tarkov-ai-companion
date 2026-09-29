import { describe, expect, it } from "vitest";
import {
  calculateCmPer360,
  calculateMatchedSensitivity,
  estimateAdsVerticalFov,
  estimateTarkovSensitivity,
  getCenterProjectionScale,
  summarizeCalibration,
  verticalToHorizontalFov,
} from "./sensitivity";

describe("Tarkov sensitivity estimates", () => {
  it("converts vertical FOV using the supplied aspect ratio", () => {
    expect(verticalToHorizontalFov(67, 16 / 9)).toBeCloseTo(99.28, 2);
    expect(verticalToHorizontalFov(75, 16 / 9)).toBeCloseTo(107.51, 2);
    expect(verticalToHorizontalFov(67, 21 / 9)).toBeGreaterThan(99.28);
  });

  it("keeps the FOV-minus-15 rule explicitly estimated", () => {
    expect(estimateAdsVerticalFov(67)).toBe(52);
    expect(getCenterProjectionScale(67, 52)).toBeCloseTo(0.7369, 3);
  });

  it("reports legacy and projection models separately", () => {
    const result = estimateTarkovSensitivity({ hipfire: 0.192, verticalFov: 67, width: 2560, height: 1440 });
    expect(result?.legacyAdsEstimate).toBeCloseTo(0.27264, 5);
    expect(result?.inverseProjectionEstimate).toBeCloseTo(0.261, 3);
    expect(result?.aspectRatio).toBeCloseTo(16 / 9, 5);
  });

  it("rejects invalid contexts", () => {
    expect(estimateTarkovSensitivity({ hipfire: 0, verticalFov: 67, width: 2560, height: 1440 })).toBeNull();
    expect(estimateTarkovSensitivity({ hipfire: 0.2, verticalFov: 10, width: 2560, height: 1440 })).toBeNull();
  });
});

describe("manual calibration math", () => {
  it("normalizes partial rotations to cm/360", () => {
    expect(calculateCmPer360(20, 180)).toBe(40);
    expect(calculateCmPer360(30, 270)).toBe(40);
    expect(calculateCmPer360(0, 360)).toBeNull();
  });

  it("reports repeatability without hiding the sample count", () => {
    const summary = summarizeCalibration([39, 40, 41]);
    expect(summary?.meanCmPer360).toBe(40);
    expect(summary?.standardDeviation).toBeCloseTo(0.8165, 4);
    expect(summary?.coefficientOfVariationPct).toBeCloseTo(2.041, 3);
    expect(summary?.sampleCount).toBe(3);
  });

  it("scales the measured setting toward the reference cm/360", () => {
    expect(calculateMatchedSensitivity(0.27, 50, 40)).toBeCloseTo(0.3375, 5);
    expect(calculateMatchedSensitivity(0.27, 40, 50)).toBeCloseTo(0.216, 5);
  });
});
