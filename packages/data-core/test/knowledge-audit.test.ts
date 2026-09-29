import { describe, expect, it } from "vitest";
import { auditProgressionKnowledge, parseKnowledgeAuditMode } from "../src/knowledge-audit.js";
import { parseStoryDataset } from "../src/story/schema.js";
import type { Task } from "../src/tasks.js";

const task = (overrides: Partial<Task> = {}): Task => ({
  id: "task-1",
  name: "Task 1",
  trader: "trader-1",
  taskRequirements: [],
  traderRequirements: [],
  objectives: [],
  ...overrides,
});

const story = parseStoryDataset({
  schemaVersion: 1,
  gameVersion: "test",
  attribution: "test",
  chapters: [
    {
      id: "chapter-1",
      name: "Chapter 1",
      sourceTaskId: "task-1",
      wikiPage: "Chapter_1",
      order: 1,
      stages: [
        {
          id: "stage-1",
          name: "Stage 1",
          sourceTaskId: "task-1",
          sourceObjectiveId: "objective-1",
        },
      ],
    },
  ],
  decisions: [],
  endings: [
    { id: "a", name: "A", subtitle: "A", description: "A" },
    { id: "b", name: "B", subtitle: "B", description: "B" },
    { id: "c", name: "C", subtitle: "C", description: "C" },
    { id: "d", name: "D", subtitle: "D", description: "D" },
  ],
});

describe("progression knowledge audit", () => {
  it.each([
    [[], "regular"],
    [["--pvp"], "regular"],
    [["--regular"], "regular"],
    [["--pve"], "pve"],
    [["--seasonal"], "pvp-season"],
    [["--pvp-season"], "pvp-season"],
  ] as const)("parses mode argument %j", (args, expected) => {
    expect(parseKnowledgeAuditMode([...args])).toBe(expected);
  });

  it("rejects unsupported or conflicting mode arguments", () => {
    expect(() => parseKnowledgeAuditMode(["--unknown"])).toThrow(/Usage/);
    expect(() => parseKnowledgeAuditMode(["--pvp", "--pve"])).toThrow(/Usage/);
  });

  it("profiles task, graph, and story binding coverage", () => {
    const audit = auditProgressionKnowledge(
      {
        "task-1": task({
          wikiLink: "https://example.test/task-1",
          objectives: [{ id: "objective-1", type: "visit", description: "Visit", maps: ["map-1"] }],
        }),
        "task-2": task({
          id: "task-2",
          name: "Task 2",
          taskRequirements: [{ task: "task-1", status: ["complete"] }],
        }),
      },
      story,
    );

    expect(audit.tasks.total).toBe(2);
    expect(audit.tasks.wikiLinks).toEqual({ present: 1, total: 2, percent: 50 });
    expect(audit.graph).toMatchObject({ directUnlockEdges: 1, tasksWithDirectUnlocks: 1 });
    expect(audit.story.chapterQuestBindings.percent).toBe(100);
    expect(audit.story.stageObjectiveBindings.percent).toBe(100);
    expect(audit.readyForGoalPlanning).toBe(true);
    expect(audit.findings).toEqual([]);
  });

  it("blocks goal planning when story stages lack canonical quest ownership", () => {
    const unboundStory = parseStoryDataset({
      ...story,
      chapters: story.chapters.map((chapter) => ({
        ...chapter,
        stages: chapter.stages.map(({ sourceTaskId: _task, sourceObjectiveId: _objective, ...stage }) => stage),
      })),
    });

    const audit = auditProgressionKnowledge({ "task-1": task() }, unboundStory);

    expect(audit.readyForGoalPlanning).toBe(false);
    expect(audit.findings).toContainEqual(
      expect.objectContaining({ id: "story-canonical-bindings-incomplete", severity: "blocker" }),
    );
  });

  it("blocks task planning when objective text is an unresolved locale key", () => {
    const audit = auditProgressionKnowledge({
      "task-1": task({ objectives: [{ id: "657333fee3fbaa77d3b5cd7c", type: "visit", description: "657333fee3fbaa77d3b5cd7c" }] }),
    }, story);

    expect(audit.tasks.objectiveDescriptions.percent).toBe(0);
    expect(audit.findings).toContainEqual(expect.objectContaining({
      id: "task-objective-descriptions-incomplete",
      severity: "blocker",
    }));
    expect(audit.goalReadiness.taskGoals).toBe(false);
  });
});
