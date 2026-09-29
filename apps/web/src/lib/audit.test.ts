import { describe, expect, it } from "vitest";
import { sortFindings } from "./audit";
import { readAudit } from "./normalize";
import type { AuditFinding } from "../api/types";

const finding = (key: string, severity: AuditFinding["severity"]): AuditFinding => ({
  key,
  current: 1,
  recommended: 0,
  why: "because",
  severity,
});

describe("sortFindings", () => {
  it("orders high → medium → low", () => {
    const sorted = sortFindings([
      finding("a", "low"),
      finding("b", "high"),
      finding("c", "medium"),
      finding("d", "high"),
    ]);
    expect(sorted.map((f) => f.severity)).toEqual(["high", "high", "medium", "low"]);
  });

  it("does not mutate the input", () => {
    const input = [finding("a", "low"), finding("b", "high")];
    sortFindings(input);
    expect(input.map((f) => f.severity)).toEqual(["low", "high"]);
  });
});

describe("readAudit normalizer", () => {
  it("reads findings/confirmations/sensitivity from the full settings response", () => {
    const res = readAudit({
      dir: "x",
      audit: {
        findings: [
          { key: "Graphics.SSR", current: "Ultra", recommended: "Off", why: "cost", severity: "high" },
          { key: "PostFx.Brightness", current: 82, recommended: 0, why: "washes out", severity: "bogus" },
        ],
        confirmations: [{ key: "Graphics.VSync", label: "VSync Off", current: false, why: "latency" }],
        sensitivity: { hipfire: 0.192, ads: 0.27, baseFov: 67 },
      },
    });
    expect(res.findings).toHaveLength(2);
    expect(res.findings[0]).toMatchObject({ key: "Graphics.SSR", severity: "high" });
    expect(res.findings[1]!.severity).toBe("low"); // unknown severity coerced
    expect(res.confirmations[0]).toMatchObject({ key: "Graphics.VSync", current: false });
    expect(res.sensitivity.hipfire).toBe(0.192);
    expect(res.sensitivity.baseFov).toBe(67);
  });

  it("degrades to empty for garbage / missing payloads", () => {
    const empty = readAudit(null);
    expect(empty.findings).toEqual([]);
    expect(empty.confirmations).toEqual([]);
    expect(empty.sensitivity).toEqual({});
  });
});
