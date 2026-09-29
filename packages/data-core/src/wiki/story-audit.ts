import type { StoryDataset } from "../story/schema.js";

const WIKI_API = "https://escapefromtarkov.fandom.com/api.php";
const MATCH_THRESHOLD = 0.6;
const MIN_CHAPTER_COVERAGE = 75;

export interface WikiStoryPage {
  title: string;
  url: string;
  pageId: number;
  revisionId: number;
  objectives: Array<{ text: string; optional: boolean }>;
  wikitext: string;
}

export interface WikiChapterAudit {
  chapterId: string;
  title: string;
  revisionId: number;
  canonicalObjectives: number;
  wikiObjectives: number;
  matchedObjectives: number;
  coveragePercent: number;
  wikiCoveragePercent: number;
  optionalDisagreements: number;
  unmatchedCanonical: Array<{ id: string; text: string }>;
  unmatchedWiki: string[];
  optionalityDisagreementDetails: Array<{
    id: string;
    canonicalOptional: boolean;
    wikiOptional: boolean;
    canonicalText: string;
    wikiText: string;
  }>;
}

export interface WikiStoryAudit {
  observedAt: string;
  source: string;
  chapters: WikiChapterAudit[];
  facts: {
    endings: { revisionId: number; expected: string[]; present: string[] };
    prestigeLevels: { revisionId: number; expected: number; present: number };
    networkProviderUnlocks: { revisionId: number; expected: string[]; present: string[] };
  };
  findings: Array<{ id: string; severity: "blocker" | "warning"; message: string }>;
  ready: boolean;
}

export function cleanWikiText(text: string): string {
  return text
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/'{2,}/g, "")
    .replace(/^[ *:]+|[ *:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseWikiObjectives(wikitext: string): Array<{ text: string; optional: boolean }> {
  const section = /==\s*Objectives\s*==([\s\S]*?)(\n==[^=]|$)/i.exec(wikitext)?.[1];
  if (!section) return [];
  return section.split("\n").flatMap((raw) => {
    const line = raw.trim();
    if (!line.startsWith("*")) return [];
    const optional = /\(\s*'{0,2}\s*optional\s*'{0,2}\s*\)/i.test(line);
    const text = cleanWikiText(line.replace(/\(\s*'{0,2}\s*optional\s*'{0,2}\s*\)/gi, ""));
    return text ? [{ text, optional }] : [];
  });
}

function normalize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\b\d[\d,]*\b/g, "#")
    .replace(/[^a-z# ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

export function wikiTextSimilarity(left: string, right: string): number {
  const a = normalize(left);
  const b = normalize(right);
  if (a.length === 0 || b.length === 0) return 0;
  const remaining = [...b];
  let matches = 0;
  for (const token of a) {
    const index = remaining.indexOf(token);
    if (index < 0) continue;
    matches += 1;
    remaining.splice(index, 1);
  }
  return (2 * matches) / (a.length + b.length);
}

function wikiTitle(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\/wiki\//, ""));
}

export async function fetchWikiPage(title: string): Promise<WikiStoryPage> {
  const params = new URLSearchParams({ action: "parse", page: title, prop: "wikitext|revid", format: "json" });
  const response = await fetch(`${WIKI_API}?${params}`, {
    headers: { "User-Agent": "TarkovAICompanion/0.1 progression knowledge audit" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${title}: Wiki HTTP ${response.status}`);
  const body = (await response.json()) as {
    parse?: { title?: string; pageid?: number; revid?: number; wikitext?: { "*"?: string } };
    error?: { info?: string };
  };
  const parsed = body.parse;
  const wikitext = parsed?.wikitext?.["*"];
  if (!parsed?.title || !parsed.pageid || !parsed.revid || typeof wikitext !== "string") {
    throw new Error(`${title}: incomplete Wiki response${body.error?.info ? ` (${body.error.info})` : ""}`);
  }
  return {
    title: parsed.title,
    url: `https://escapefromtarkov.fandom.com/wiki/${encodeURIComponent(title)}`,
    pageId: parsed.pageid,
    revisionId: parsed.revid,
    objectives: parseWikiObjectives(wikitext),
    wikitext,
  };
}

export function auditChapter(chapter: StoryDataset["chapters"][number], page: WikiStoryPage): WikiChapterAudit {
  let matchedObjectives = 0;
  const unmatchedWikiIndexes = new Set(page.objectives.map((_, index) => index));
  const unmatchedCanonical: WikiChapterAudit["unmatchedCanonical"] = [];
  const optionalityDisagreementDetails: WikiChapterAudit["optionalityDisagreementDetails"] = [];
  for (const stage of chapter.stages) {
    const best = [...unmatchedWikiIndexes]
      .map((index) => ({ index, objective: page.objectives[index]!, ratio: wikiTextSimilarity(stage.name, page.objectives[index]!.text) }))
      .sort((left, right) => right.ratio - left.ratio)[0];
    if (!best || best.ratio < MATCH_THRESHOLD) {
      unmatchedCanonical.push({ id: stage.id, text: stage.name });
      continue;
    }
    matchedObjectives += 1;
    unmatchedWikiIndexes.delete(best.index);
    if (Boolean(stage.optional) !== best.objective.optional) {
      optionalityDisagreementDetails.push({
        id: stage.id,
        canonicalOptional: Boolean(stage.optional),
        wikiOptional: best.objective.optional,
        canonicalText: stage.name,
        wikiText: best.objective.text,
      });
    }
  }
  return {
    chapterId: chapter.id,
    title: page.title,
    revisionId: page.revisionId,
    canonicalObjectives: chapter.stages.length,
    wikiObjectives: page.objectives.length,
    matchedObjectives,
    coveragePercent: Number(((matchedObjectives / chapter.stages.length) * 100).toFixed(1)),
    wikiCoveragePercent: page.objectives.length === 0
      ? 0
      : Number(((matchedObjectives / page.objectives.length) * 100).toFixed(1)),
    optionalDisagreements: optionalityDisagreementDetails.length,
    unmatchedCanonical,
    unmatchedWiki: [...unmatchedWikiIndexes].map((index) => page.objectives[index]!.text),
    optionalityDisagreementDetails,
  };
}

function headings(wikitext: string): string[] {
  return [...wikitext.matchAll(/^={2,}\s*([^=\n]+?)\s*={2,}\s*$/gm)].map((match) => cleanWikiText(match[1] ?? ""));
}

export async function auditStoryAgainstWiki(story: StoryDataset): Promise<WikiStoryAudit> {
  const chapterPages = await Promise.all(story.chapters.map((chapter) => fetchWikiPage(wikiTitle(chapter.wikiPage))));
  const [endingsPage, prestigePage, networkPage] = await Promise.all([
    fetchWikiPage("Endings"),
    fetchWikiPage("Prestige"),
    fetchWikiPage("Network_Provider_-_Part_1"),
  ]);
  const chapters = story.chapters.map((chapter, index) => auditChapter(chapter, chapterPages[index]!));
  const findings: WikiStoryAudit["findings"] = chapters
    .filter((chapter) => chapter.wikiCoveragePercent < MIN_CHAPTER_COVERAGE || chapter.optionalDisagreements > 0)
    .map((chapter) => ({
      id: `wiki-story-${chapter.chapterId}`,
      severity: "blocker" as const,
      message: `${chapter.title} matches ${chapter.coveragePercent}% of canonical objectives and ${chapter.wikiCoveragePercent}% of Wiki objectives with ${chapter.optionalDisagreements} optionality disagreements.`,
    }));
  const blockedChapters = new Set(findings.map((finding) => finding.id));
  findings.push(...chapters
    .filter((chapter) => !blockedChapters.has(`wiki-story-${chapter.chapterId}`))
    .filter((chapter) => chapter.coveragePercent < 100 || chapter.wikiCoveragePercent < 100)
    .map((chapter) => ({
      id: `wiki-story-${chapter.chapterId}-grain-difference`,
      severity: "warning" as const,
      message: `${chapter.title} retains ${chapter.unmatchedCanonical.length} unmatched canonical and ${chapter.unmatchedWiki.length} unmatched Wiki objectives for review.`,
    })));
  const expectedEndings = story.endings.map((ending) => ending.id);
  const endingHeadings = headings(endingsPage.wikitext).map((heading) => heading.toLowerCase());
  const presentEndings = expectedEndings.filter((ending) => endingHeadings.includes(ending));
  const prestigeLevels = new Set(
    [...prestigePage.wikitext.matchAll(/Prestige\s+(\d)/gi)].map((match) => Number(match[1])),
  );
  const expectedUnlocks = ["Batya", "The Ticket"];
  const presentUnlocks = expectedUnlocks.filter((name) => networkPage.wikitext.includes(name));
  if (presentEndings.length !== expectedEndings.length) {
    findings.push({ id: "wiki-endings-incomplete", severity: "blocker", message: "The Wiki does not confirm all canonical endings." });
  }
  if (prestigeLevels.size < 6) {
    findings.push({ id: "wiki-prestige-incomplete", severity: "blocker", message: `The Wiki confirms ${prestigeLevels.size}/6 prestige levels.` });
  }
  if (presentUnlocks.length !== expectedUnlocks.length) {
    findings.push({ id: "wiki-network-provider-unlocks-incomplete", severity: "blocker", message: "The Wiki does not confirm both story unlock alternatives for Network Provider - Part 1." });
  }
  return {
    observedAt: new Date().toISOString(),
    source: WIKI_API,
    chapters,
    facts: {
      endings: { revisionId: endingsPage.revisionId, expected: expectedEndings, present: presentEndings },
      prestigeLevels: { revisionId: prestigePage.revisionId, expected: 6, present: prestigeLevels.size },
      networkProviderUnlocks: { revisionId: networkPage.revisionId, expected: expectedUnlocks, present: presentUnlocks },
    },
    findings,
    ready: findings.every((finding) => finding.severity !== "blocker"),
  };
}
