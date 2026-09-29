import { auditProgressionKnowledge, parseKnowledgeAuditMode } from "../knowledge-audit.js";
import { loadWorld } from "../load.js";

function run(args: string[]): void {
  const world = loadWorld(parseKnowledgeAuditMode(args));
  const audit = auditProgressionKnowledge(world.graph.tasks, world.story, world.prestige, world.storyEvidence);
  if (world.overlay.removedRequirementEdges.length > 0) {
    audit.findings.push({
      id: "disabled-task-requirements-removed",
      severity: "warning",
      message: `${world.overlay.removedRequirementEdges.length} stale requirements targeting disabled tasks were removed and receipted.`,
    });
  }
  const provenanceFields = Object.values(world.overlay.fields).reduce((sum, fields) => sum + fields.length, 0);

  console.log(
    JSON.stringify(
      {
        version: world.ref.version,
        mode: world.mode,
        overlay: {
          applied: world.overlay.applied,
          source: world.overlay.source,
          commit: world.overlay.commit,
          version: world.overlay.version,
          generated: world.overlay.generated,
          pinnedAt: world.overlay.pinnedAt,
          patchedTasks: world.overlay.patchedTasks,
          addedTasks: world.overlay.addedTasks,
          disabledTasks: world.overlay.disabledTasks.length,
          removedDisabledRequirementEdges: world.overlay.removedRequirementEdges.length,
          provenanceTasks: Object.keys(world.overlay.fields).length,
          provenanceFields,
          ...(world.overlay.reason ? { reason: world.overlay.reason } : {}),
        },
        prestigeSourceMode: world.prestigeSourceMode,
        seasonalPerks: world.seasonalPerks.length,
        ...audit,
      },
      null,
      2,
    ),
  );
}

try {
  run(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
