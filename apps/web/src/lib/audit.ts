/**
 * Pure presentational helpers for the Coach Config Audit.
 * No React, no fetching — just ordering + copy generation, so they're unit-
 * testable without a DOM.
 */
import type { AuditFinding, AuditSeverity } from "../api/types";

export const SEVERITY_RANK: Record<AuditSeverity, number> = { high: 0, medium: 1, low: 2 };

/** Prioritized order: high → medium → low (stable within a tier). */
export function sortFindings(findings: AuditFinding[]): AuditFinding[] {
  return [...findings].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

