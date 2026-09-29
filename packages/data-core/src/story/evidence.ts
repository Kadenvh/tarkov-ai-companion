import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { overlayDir } from "../paths.js";
import { replaceTicketChapter } from "./ticket.js";
import { parseStoryDataset, type StoryDataset } from "./schema.js";

const ChapterEvidence = z.object({
  revisionId: z.number().int().positive(),
  canonicalObjectives: z.number().int().nonnegative(),
  wikiObjectives: z.number().int().nonnegative(),
  coveragePercent: z.number().min(0).max(100),
  wikiCoveragePercent: z.number().min(0).max(100).optional(),
  verified: z.boolean(),
});

export const WikiStoryEvidence = z.object({
  schemaVersion: z.literal(1),
  overlayVersion: z.string(),
  observedAt: z.string(),
  source: z.string().url(),
  chapters: z.record(z.string(), ChapterEvidence),
  facts: z.object({
    endings: z.object({ revisionId: z.number(), verified: z.boolean(), values: z.array(z.string()) }),
    prestige: z.object({ revisionId: z.number(), verified: z.boolean(), levels: z.number().int() }),
    networkProviderUnlocks: z.object({
      revisionId: z.number(),
      verified: z.boolean(),
      chapterIds: z.array(z.string()),
      taskId: z.string(),
      semantics: z.literal("any"),
    }),
  }),
  objectiveCorrections: z.record(
    z.string(),
    z.object({
      optional: z.boolean(),
      chapterId: z.string(),
      reason: z.string(),
      maps: z.array(z.string()).optional(),
      hint: z.string().optional(),
    }),
  ),
  pinnedChapterSources: z.record(z.string(), z.object({ file: z.string(), revisionId: z.number().int().positive() })),
  blockers: z.array(z.object({ id: z.string(), message: z.string() })),
});
export type WikiStoryEvidence = z.infer<typeof WikiStoryEvidence>;

export function loadWikiStoryEvidence(): WikiStoryEvidence {
  const file = join(overlayDir(), "wiki-story-evidence.json");
  return WikiStoryEvidence.parse(JSON.parse(readFileSync(file, "utf8")));
}

export function applyWikiStoryEvidence(story: StoryDataset, evidence: WikiStoryEvidence): StoryDataset {
  const corrected = parseStoryDataset({
    ...story,
    attribution: `${story.attribution}; EFT Wiki revisions observed ${evidence.observedAt}`,
    chapters: story.chapters.map((chapter) => ({
      ...chapter,
      stages: chapter.stages.map((stage) => {
        const correction = evidence.objectiveCorrections[stage.id];
        return correction
          ? {
              ...stage,
              optional: correction.optional,
              ...(correction.maps ? { maps: correction.maps } : {}),
              ...(correction.hint ? { hint: correction.hint } : {}),
            }
          : stage;
      }),
    })),
  });
  const ticketSource = evidence.pinnedChapterSources["the-ticket"];
  if (!ticketSource) return corrected;
  if (ticketSource.revisionId !== evidence.chapters["the-ticket"]?.revisionId) {
    throw new Error("The Ticket pinned source revision does not match its evidence receipt");
  }
  const wikitext = readFileSync(join(overlayDir(), ticketSource.file), "utf8");
  return replaceTicketChapter(corrected, wikitext);
}
