import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { LoadedWorld } from "../load.js";
import { overlayDir } from "../paths.js";
import type { Task } from "../tasks.js";
import { parseQuestInfobox, type QuestInfobox } from "./infobox.js";
import { parseWikiObjectives, wikiTextSimilarity } from "./story-audit.js";

const WIKI_API = "https://escapefromtarkov.fandom.com/api.php";
const BATCH_SIZE = 20;
const OBJECTIVE_MATCH_THRESHOLD = 0.6;

export interface WikiTaskPage {
  title: string;
  revisionId: number;
  wikitext: string;
}

export interface WikiTaskDiscrepancy {
  taskId: string;
  taskName: string;
  wikiTitle: string;
  revisionId: number | null;
  fields: string[];
  severity: "blocker" | "warning";
  details: string[];
}

export interface WikiTaskAudit {
  observedAt: string;
  source: string;
  snapshotVersion: string;
  mode: string;
  summary: {
    tasks: number;
    pages: number;
    infoboxes: number;
    objectives: number;
    matchedObjectives: number;
    objectiveCoveragePercent: number;
    blockerCount: number;
    warningCount: number;
  };
  revisions: Record<string, number>;
  discrepancies: WikiTaskDiscrepancy[];
  ready: boolean;
}

function titleFromLink(link: string | undefined): string | null {
  if (!link) return null;
  const match = /\/wiki\/([^#?]+)/.exec(link);
  return match?.[1] ? decodeURIComponent(match[1]).replace(/_/g, " ") : null;
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/\[(?:pvp|pve)\s+zone\]/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function sameSet(left: string[], right: string[]): boolean {
  const a = [...new Set(left.map(normalize))].sort();
  const b = [...new Set(right.map(normalize))].sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function batches<T>(values: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(values.length / size) }, (_, index) =>
    values.slice(index * size, (index + 1) * size),
  );
}

export async function fetchWikiTaskPages(titles: string[]): Promise<Map<string, WikiTaskPage>> {
  const pages = new Map<string, WikiTaskPage>();
  for (const batch of batches([...new Set(titles)], BATCH_SIZE)) {
    const params = new URLSearchParams({
      action: "query",
      prop: "revisions",
      rvprop: "ids|content",
      rvslots: "main",
      redirects: "1",
      format: "json",
      formatversion: "2",
      titles: batch.join("|"),
    });
    const response = await fetch(`${WIKI_API}?${params}`, {
      headers: { "User-Agent": "TarkovAICompanion/0.1 task knowledge audit" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Wiki HTTP ${response.status}`);
    const body = await response.json() as {
      query?: {
        redirects?: Array<{ from: string; to: string }>;
        pages?: Array<{
          title?: string;
          missing?: boolean;
          revisions?: Array<{ revid?: number; slots?: { main?: { content?: string; "*"?: string } } }>;
        }>;
      };
    };
    const redirects = new Map((body.query?.redirects ?? []).map((row) => [normalize(row.from), row.to]));
    for (const row of body.query?.pages ?? []) {
      const revision = row.revisions?.[0];
      const wikitext = revision?.slots?.main?.content ?? revision?.slots?.main?.["*"];
      if (!row.title || row.missing || !revision?.revid || typeof wikitext !== "string") continue;
      const page = { title: row.title, revisionId: revision.revid, wikitext };
      pages.set(normalize(row.title), page);
    }
    for (const title of batch) {
      const redirected = redirects.get(normalize(title));
      const page = pages.get(normalize(redirected ?? title));
      if (page) pages.set(normalize(title), page);
    }
  }
  return pages;
}

function matchObjectives(task: Task, page: WikiTaskPage): { total: number; matched: number; optionalityMismatch: boolean } {
  const wiki = parseWikiObjectives(page.wikitext);
  const available = new Set(wiki.map((_, index) => index));
  let matched = 0;
  let optionalityMismatch = false;
  for (const objective of task.objectives) {
    const best = [...available]
      .map((index) => ({ index, score: wikiTextSimilarity(objective.description ?? objective.type, wiki[index]!.text) }))
      .sort((left, right) => right.score - left.score)[0];
    if (!best || best.score < OBJECTIVE_MATCH_THRESHOLD) continue;
    matched += 1;
    available.delete(best.index);
    if (Boolean(objective.optional) !== wiki[best.index]!.optional) optionalityMismatch = true;
  }
  return { total: task.objectives.length, matched, optionalityMismatch };
}

function auditTask(world: LoadedWorld, task: Task, page: WikiTaskPage | undefined): {
  discrepancy: WikiTaskDiscrepancy | null;
  objectives: number;
  matchedObjectives: number;
  hasInfobox: boolean;
} {
  const wikiTitle = titleFromLink(task.wikiLink) ?? task.name;
  if (!page) {
    return {
      discrepancy: { taskId: task.id, taskName: task.name, wikiTitle, revisionId: null, fields: ["page"], severity: "blocker", details: ["Wiki page was not returned"] },
      objectives: task.objectives.length,
      matchedObjectives: 0,
      hasInfobox: false,
    };
  }
  const infobox = parseQuestInfobox(page.wikitext);
  const objectiveMatch = matchObjectives(task, page);
  const fields: string[] = [];
  const details: string[] = [];
  let severity: WikiTaskDiscrepancy["severity"] = "warning";
  if (!infobox) {
    fields.push("infobox");
    details.push("Infobox quest was not parsed");
    severity = "blocker";
  } else {
    const prerequisites = task.taskRequirements.map((requirement) => world.taskName(requirement.task));
    const unlocks = world.graph.unlocks.get(task.id)?.map((id) => world.taskName(id)) ?? [];
    if (!sameSet(prerequisites, infobox.previous)) {
      fields.push("previous");
      details.push(`canonical=[${prerequisites.join("; ")}] wiki=[${infobox.previous.join("; ")}]`);
      severity = "blocker";
    }
    if (!sameSet(unlocks, infobox.leadsTo)) {
      fields.push("leadsTo");
      details.push(`canonical=[${unlocks.join("; ")}] wiki=[${infobox.leadsTo.join("; ")}]`);
      severity = "blocker";
    }
    if (infobox.kappaRequired !== null && infobox.kappaRequired !== Boolean(task.kappaRequired)) {
      fields.push("kappaRequired");
      details.push(`canonical=${Boolean(task.kappaRequired)} wiki=${infobox.kappaRequired}`);
      severity = "blocker";
    }
  }
  if (objectiveMatch.total > 0 && objectiveMatch.matched / objectiveMatch.total < OBJECTIVE_MATCH_THRESHOLD) {
    fields.push("objectives");
    details.push(`matched ${objectiveMatch.matched}/${objectiveMatch.total} canonical objectives`);
    severity = "blocker";
  }
  if (objectiveMatch.optionalityMismatch) {
    fields.push("objectiveOptionality");
    details.push("Canonical and Wiki optionality disagree");
    severity = "blocker";
  }
  return {
    discrepancy: fields.length === 0 ? null : { taskId: task.id, taskName: task.name, wikiTitle, revisionId: page.revisionId, fields, severity, details },
    objectives: objectiveMatch.total,
    matchedObjectives: objectiveMatch.matched,
    hasInfobox: Boolean(infobox),
  };
}

export async function auditTasksAgainstWiki(world: LoadedWorld): Promise<WikiTaskAudit> {
  const tasks = Object.values(world.graph.tasks);
  const titles = tasks.map((task) => titleFromLink(task.wikiLink) ?? task.name);
  const pages = await fetchWikiTaskPages(titles);
  const results = tasks.map((task) => auditTask(world, task, pages.get(normalize(titleFromLink(task.wikiLink) ?? task.name))));
  const discrepancies = results.flatMap((result) => result.discrepancy ? [result.discrepancy] : []);
  const objectives = results.reduce((sum, result) => sum + result.objectives, 0);
  const matchedObjectives = results.reduce((sum, result) => sum + result.matchedObjectives, 0);
  const revisions = Object.fromEntries([...pages.values()].map((page) => [page.title, page.revisionId]));
  return {
    observedAt: new Date().toISOString(),
    source: WIKI_API,
    snapshotVersion: world.ref.version,
    mode: world.mode,
    summary: {
      tasks: tasks.length,
      pages: new Set([...pages.values()].map((page) => page.title)).size,
      infoboxes: results.filter((result) => result.hasInfobox).length,
      objectives,
      matchedObjectives,
      objectiveCoveragePercent: objectives === 0 ? 100 : Number((matchedObjectives / objectives * 100).toFixed(1)),
      blockerCount: discrepancies.filter((row) => row.severity === "blocker").length,
      warningCount: discrepancies.filter((row) => row.severity === "warning").length,
    },
    revisions,
    discrepancies,
    ready: discrepancies.every((row) => row.severity !== "blocker"),
  };
}

export function loadWikiTaskAudit(version: string, mode: string): WikiTaskAudit | null {
  const file = join(overlayDir(), `wiki-task-evidence-${version}-${mode}.json`);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as WikiTaskAudit;
  } catch {
    return null;
  }
}
