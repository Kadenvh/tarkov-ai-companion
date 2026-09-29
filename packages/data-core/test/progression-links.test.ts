import { describe, expect, it } from "vitest";
import { buildStoryTaskBridge } from "../src/progression-links.js";
import { parseStoryDataset } from "../src/story/schema.js";
import type { Task } from "../src/tasks.js";

const task: Task = {
  id: "network-provider",
  name: "Network Provider - Part 1",
  trader: "lightkeeper",
  taskRequirements: [],
  traderRequirements: [],
  objectives: [],
};

const story = parseStoryDataset({
  schemaVersion: 1,
  gameVersion: "test",
  attribution: "test",
  chapters: ["batya", "the-ticket"].map((id, order) => ({
    id,
    name: id,
    sourceTaskId: `${id}-quest`,
    wikiPage: id,
    order: order + 1,
    questUnlocks: ["network-provider"],
    stages: [{ id: `${id}-objective`, name: id }],
  })),
  decisions: [],
  endings: ["a", "b", "c", "d"].map((id) => ({ id, name: id, subtitle: id, description: id })),
});

describe("story-to-task progression bridge", () => {
  it("preserves alternative chapter unlocks as an explicit OR group", () => {
    const bridge = buildStoryTaskBridge(story, { [task.id]: task });

    expect(bridge.edges).toHaveLength(2);
    expect(bridge.unlockGroups).toEqual([
      {
        taskId: "network-provider",
        semantics: "any",
        chapterIds: ["batya", "the-ticket"],
      },
    ]);
    expect(bridge.edges[0]?.evidencePath).toBe("storyChapters.batya.questUnlocks[0]");
    expect(bridge.unresolvedTaskIds).toEqual([]);
  });

  it("reports unresolved cross-plane task targets without inventing a join", () => {
    expect(buildStoryTaskBridge(story, {}).unresolvedTaskIds).toEqual(["network-provider"]);
  });
});
