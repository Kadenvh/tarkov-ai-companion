import { describe, expect, it } from "vitest";
import { loadWorld, parseStoryDataset } from "@tac/data-core";
import { evaluateStoryState } from "../src/story-state.js";

const story = parseStoryDataset({
  schemaVersion: 1,
  gameVersion: "test",
  attribution: "test",
  chapters: [
    {
      id: "chapter",
      name: "Chapter",
      wikiPage: "Chapter",
      order: 1,
      stages: [
        { id: "required", name: "Required" },
        { id: "left", name: "Left", mutuallyExclusiveWith: ["right"] },
        { id: "right", name: "Right", mutuallyExclusiveWith: ["left"] },
        { id: "optional", name: "Optional", optional: true },
      ],
    },
  ],
  decisions: [{
    id: "choice",
    chapter: "chapter",
    question: "Choose",
    confidence: "verified",
    options: [
      { id: "left", label: "Left", effects: {} },
      { id: "right", label: "Right", effects: {} },
    ],
  }],
  endings: ["a", "b", "c", "d"].map((id) => ({ id, name: id, subtitle: id, description: id })),
});

describe("player story-state evaluation", () => {
  it("counts a mutually-exclusive branch as one required unit", () => {
    const result = evaluateStoryState(story, {
      stages: { required: true, left: true },
      decisions: { choice: "left" },
    });

    expect(result.chapters[0]).toMatchObject({ status: "complete", stagesComplete: 2, stagesTotal: 2 });
  });

  it("rejects unknown persisted ids", () => {
    const result = evaluateStoryState(story, {
      stages: { missing: true },
      decisions: { choice: "missing", unknown: "value" },
    });

    expect(result.invalidStageIds).toEqual(["missing"]);
    expect(result.invalidDecisions).toEqual([
      { decisionId: "choice", optionId: "missing" },
      { decisionId: "unknown", optionId: "value" },
    ]);
  });

  it("requires only the selected conjunctive branch", () => {
    const conditional = parseStoryDataset({
      ...story,
      chapters: [{
        ...story.chapters[0],
        stages: [
          { id: "shared", name: "Shared" },
          { id: "yes", name: "Yes", conditions: [{ decision: "choice", option: "left" }] },
          { id: "no", name: "No", conditions: [{ decision: "choice", option: "right" }] },
        ],
      }],
    });
    const result = evaluateStoryState(conditional, {
      stages: { shared: true, yes: true },
      decisions: { choice: "left" },
    });

    expect(result.chapters[0]).toMatchObject({ status: "complete", stagesComplete: 2, stagesTotal: 2 });
  });

  it("uses the verified Wiki revision for The Ticket", () => {
    const world = loadWorld("regular");
    const result = evaluateStoryState(world.story, { stages: {}, decisions: {} }, world.storyEvidence);

    expect(result.chapters.find((chapter) => chapter.chapterId === "the-ticket")).toMatchObject({
      status: "not-started",
      evidenceRevisionId: 346748,
    });
    expect(result.blockers).toEqual([]);
  });
});
