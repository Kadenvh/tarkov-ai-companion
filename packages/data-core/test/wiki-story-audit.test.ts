import { describe, expect, it } from "vitest";
import { auditChapter, parseWikiObjectives } from "../src/wiki/story-audit.js";

describe("Wiki story audit parser", () => {
  it("extracts required and nested optional MediaWiki objectives", () => {
    const objectives = parseWikiObjectives(`
== Objectives ==
* Talk to [[Mechanic]]
** (''Optional'') Find 5 [[Dogtag|PMC dogtags]] in raid
** (Optional) Find 3 [[Toolset|toolsets]]
== Guide ==
* ignored
`);

    expect(objectives).toEqual([
      { text: "Talk to Mechanic", optional: false },
      { text: "Find 5 PMC dogtags in raid", optional: true },
      { text: "Find 3 toolsets", optional: true },
    ]);
  });

  it("matches each Wiki objective at most once", () => {
    const result = auditChapter(
      {
        id: "chapter",
        name: "Chapter",
        wikiPage: "Chapter",
        order: 1,
        stages: [{ id: "one", name: "Talk to Mechanic" }, { id: "two", name: "Talk to Mechanic" }],
      },
      {
        title: "Chapter",
        url: "https://example.test",
        pageId: 1,
        revisionId: 1,
        objectives: [{ text: "Talk to Mechanic", optional: false }],
        wikitext: "",
      },
    );

    expect(result.matchedObjectives).toBe(1);
    expect(result.coveragePercent).toBe(50);
    expect(result.wikiCoveragePercent).toBe(100);
  });

  it("returns no objectives when the page has no Objectives section", () => {
    expect(parseWikiObjectives("== Rewards ==\n* Item")).toEqual([]);
  });
});
