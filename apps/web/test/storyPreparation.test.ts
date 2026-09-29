import { describe, expect, it } from "vitest";
import { nextStorySteps } from "../src/components/StoryPreparation";
import type { StoryChapter } from "../src/api/types";

const chapters: StoryChapter[] = [
  {
    id: "tour",
    name: "Tour",
    wikiPage: "https://example.test/tour",
    order: 1,
    stages: [
      { id: "required", name: "Required" },
      { id: "done", name: "Done" },
      { id: "optional", name: "Optional", optional: true },
    ],
  },
  {
    id: "locked",
    name: "Locked",
    wikiPage: "https://example.test/locked",
    order: 2,
    requirements: ["tour"],
    stages: [{ id: "later", name: "Later" }],
  },
];

describe("nextStorySteps", () => {
  it("returns incomplete required work before optional work and hides locked chapters", () => {
    const steps = nextStorySteps(chapters, new Set(), { done: true }, {});
    expect(steps.map(({ stage }) => stage.id)).toEqual(["required", "optional"]);
  });

  it("reveals dependent chapters when their requirement is complete", () => {
    const steps = nextStorySteps(chapters, new Set(["tour"]), { required: true, done: true, optional: true }, {});
    expect(steps.map(({ stage }) => stage.id)).toEqual(["later"]);
  });

  it("keeps every incomplete step accessible instead of truncating a chapter", () => {
    const manyStages: StoryChapter[] = [{
      ...chapters[0]!,
      stages: Array.from({ length: 5 }, (_, index) => ({ id: `stage-${index}`, name: `Stage ${index}` })),
    }];
    expect(nextStorySteps(manyStages, new Set(), {}, {})).toHaveLength(5);
  });
});
