import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildTaskGraph, validateGraph } from "../src/graph.js";
import { auditProgressionKnowledge } from "../src/knowledge-audit.js";
import { loadWorld } from "../src/load.js";
import { loadOverlayManifest, loadPinnedOverlay, reconcileTasks, verifyOverlayText } from "../src/overlay.js";
import { overlayDir } from "../src/paths.js";
import { latestSnapshot, loadRaw } from "../src/snapshot.js";
import { parseTasks } from "../src/tasks.js";

describe("pinned progression overlay", () => {
  it("verifies the immutable artifact against its manifest", () => {
    const manifest = loadOverlayManifest();
    const text = readFileSync(join(overlayDir(), "overlay.json"), "utf8");
    const overlay = verifyOverlayText(text, manifest);

    expect(overlay.$meta).toMatchObject({ version: "1.80", generated: manifest.generated });
    expect(() => verifyOverlayText(`${text} `, manifest)).toThrow(/content hash mismatch/);
  });

  it("reconciles the active PvP task graph without hidden structural damage", () => {
    const ref = latestSnapshot();
    const tasks = parseTasks(loadRaw(ref, "regular", "tasks"));
    const result = reconcileTasks(tasks, "regular", ref.version, loadPinnedOverlay());
    const issues = validateGraph(buildTaskGraph(result.tasks));

    expect(Object.keys(result.tasks)).toHaveLength(480);
    expect(result.receipt).toMatchObject({ applied: true, patchedTasks: 193 });
    expect(result.receipt.addedTasks).toEqual(["new_beginning_prestige_5", "new_beginning_prestige_6"]);
    expect(result.receipt.disabledTasks).toHaveLength(32);
    expect(result.receipt.removedRequirementEdges).toHaveLength(37);
    expect(issues).toMatchObject({ danglingRequirementRefs: [] });
    expect(issues.cycle).toBeNull();
  });

  it("does not apply the overlay to an unlisted snapshot", () => {
    const ref = latestSnapshot();
    const tasks = parseTasks(loadRaw(ref, "regular", "tasks"));
    const result = reconcileTasks(tasks, "regular", "future-version", loadPinnedOverlay());

    expect(result.receipt.applied).toBe(false);
    expect(result.receipt.reason).toMatch(/not pinned/);
    expect(Object.keys(result.tasks)).toHaveLength(510);
  });

  it("supplies canonical story and prestige references", () => {
    const world = loadWorld("regular");
    const audit = auditProgressionKnowledge(world.graph.tasks, world.story, world.prestige, world.storyEvidence);
    const ticket = world.story.chapters.find((chapter) => chapter.id === "the-ticket")!;
    const fallingSkies = world.story.chapters.find((chapter) => chapter.id === "falling-skies")!;

    expect(world.story.chapters).toHaveLength(10);
    expect(world.story.chapters.flatMap((chapter) => chapter.stages)).toHaveLength(489);
    expect(ticket.stages).toHaveLength(145);
    expect(ticket.stages.find((stage) => stage.id === "the-ticket-main-10")?.name).toBe('Obtain the "Ticket"');
    expect(world.story.decisions.filter((decision) => decision.chapter === "the-ticket")).toHaveLength(5);
    expect(fallingSkies.stages.find((stage) => stage.name === "Hand over the armored case to Prapor"))
      .toMatchObject({ decision: "falling_skies_case", condition: { decision: "falling_skies_case", option: "give_prapor" } });
    expect(fallingSkies.stages.find((stage) => stage.name === "Keep the armored case for yourself"))
      .toMatchObject({ decision: "falling_skies_case", condition: { decision: "falling_skies_case", option: "keep_case" } });
    expect(audit.story.stageQuestBindings.percent).toBe(100);
    expect(audit.story.stageObjectiveBindings.percent).toBe(100);
    expect(audit.story.storyQuests).toBe(119);
    expect(audit.story.chapterNativeObjectives).toBe(145);
    expect(audit.story.crossPlaneTaskJoins).toEqual({ present: 2, total: 2, percent: 100 });
    expect(audit.prestige).toMatchObject({ levels: 6, missingTaskReferences: 0, missingStoryReferences: 0 });
    expect(audit.goalReadiness).toEqual({ taskGoals: true, storyEndings: true, prestige: true });
    expect(audit.readyForGoalPlanning).toBe(true);
  });

  it("localizes every ordinary-task objective into readable English", () => {
    const world = loadWorld("regular");
    const objectives = Object.values(world.graph.tasks).flatMap((task) => task.objectives);

    expect(objectives.filter((objective) => !objective.description || /^[0-9a-f]{24}$/i.test(objective.description))).toEqual([]);
    expect(world.graph.tasks["657315df034d76585f032e01"]?.objectives.map((objective) => objective.description)).toEqual([
      "Locate the Utyos machine gun on Ground Zero",
      "Locate the AGS grenade launcher on Ground Zero",
      "Eliminate any target on Ground Zero",
    ]);
  });

  it("uses the documented regular prestige fallback for PvE", () => {
    const world = loadWorld("pve");

    expect(world.prestigeSourceMode).toBe("regular");
    expect(world.prestige).toHaveLength(6);
  });

  it("applies revision-pinned Wiki optionality corrections", () => {
    const world = loadWorld("regular");
    const stages = new Map(world.story.chapters.flatMap((chapter) => chapter.stages).map((stage) => [stage.id, stage]));

    expect(world.storyEvidence.overlayVersion).toBe("1.80");
    expect(stages.get("68cd008705dec39938e316d1")?.optional).toBe(true);
    expect(stages.get("68b83ecbe7204965a7265865")?.optional).toBe(true);
    expect(stages.get("69bbfae89ce356593c0e2f41")?.optional).toBe(false);
    expect(world.storyEvidence.chapters["the-ticket"]).toMatchObject({ verified: true, revisionId: 346748, coveragePercent: 100 });
  });
});
