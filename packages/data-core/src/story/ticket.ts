import { cleanWikiText } from "../wiki/story-audit.js";
import { parseStoryDataset, type StoryDataset } from "./schema.js";

type Stage = StoryDataset["chapters"][number]["stages"][number];
type Condition = NonNullable<Stage["conditions"]>[number];

const ALL_ENDINGS = ["savior", "survivor", "fallen", "debtor"] as const;

function sectionConditions(section: string, isAfterFinalDecision: boolean): Condition[] {
  if (section.includes("but refuse to hand in more than 2 major evidence")) {
    return [
      { decision: "ticket_kerman", option: "yes" },
      { decision: "ticket_evidence", option: "yes" },
      { decision: "ticket_final", option: "withhold_evidence" },
    ];
  }
  if (section.includes("agree to find evidence on TerraGroup")) {
    const conditions: Condition[] = [
      { decision: "ticket_kerman", option: "yes" },
      { decision: "ticket_evidence", option: "yes" },
    ];
    if (isAfterFinalDecision) conditions.push({ decision: "ticket_final", option: "hand_over_all" });
    return conditions;
  }
  if (section.includes("refuse to find evidence on TerraGroup")) {
    return [{ decision: "ticket_kerman", option: "yes" }, { decision: "ticket_evidence", option: "no" }];
  }
  if (section.includes("accept Mr. Kerman's offer")) return [{ decision: "ticket_kerman", option: "yes" }];
  if (section.includes("refuse Mr. Kerman's offer")) return [{ decision: "ticket_kerman", option: "no" }];
  return [];
}

function qualifierConditions(qualifier: string): Condition[] {
  if (/case.*given to.*Prapor/i.test(qualifier)) return [{ decision: "falling_skies_case", option: "give_prapor" }];
  if (/kept the.*case/i.test(qualifier)) return [{ decision: "falling_skies_case", option: "keep_case" }];
  if (/failed to obtain the major evidence/i.test(qualifier)) return [{ decision: "ticket_major_evidence", option: "missed" }];
  if (/received the major evidence/i.test(qualifier)) return [{ decision: "ticket_major_evidence", option: "received" }];
  if (/fail to complete.*tasks in time/i.test(qualifier)) return [{ decision: "ticket_prapor_timed", option: "failed" }];
  return [];
}

function sectionEndings(section: string, isAfterFinalDecision: boolean): Stage["endingIds"] {
  if (section.includes("Identical for all endings") || section === "") return [...ALL_ENDINGS];
  if (section.includes("refuse Mr. Kerman's offer")) return ["survivor"];
  if (section.includes("but refuse to hand in more than 2 major evidence")) return ["debtor"];
  if (section.includes("refuse to find evidence on TerraGroup")) return ["fallen"];
  if (section.includes("agree to find evidence on TerraGroup")) return isAfterFinalDecision ? ["savior"] : ["savior", "debtor"];
  if (section.includes("accept Mr. Kerman's offer")) return ["savior", "debtor", "fallen"];
  return [...ALL_ENDINGS];
}

function decisionFor(text: string, section: string): string | undefined {
  if (text === "Contact Mr. Kerman") return "ticket_kerman";
  if (text === "Obtain Intelligence Center level 3") return "ticket_major_evidence";
  if (text === "Negotiate with Mr. Kerman") return "ticket_final";
  if (text === "Complete all Prapor's tasks in time") return "ticket_prapor_timed";
  if (text === "Talk to Mr. Kerman" && section === "If you accept Mr. Kerman's offer") return "ticket_evidence";
  return undefined;
}

function objectiveId(text: string, index: number): string {
  return text === 'Obtain the "Ticket"' ? "the-ticket-main-10" : `the-ticket-wiki-${String(index + 1).padStart(3, "0")}`;
}

function parseStages(wikitext: string, chapterTaskId: string | undefined): Stage[] {
  const lines = wikitext.split(/\r?\n/);
  const stages: Stage[] = [];
  let section = "";
  let qualifier = "";
  let oneTreeQualifierDepth: number | null = null;
  let isAfterFinalDecision = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (/^===[^=].*===$/.test(line)) {
      section = cleanWikiText(line.replace(/^===|===$/g, ""));
      qualifier = "";
      oneTreeQualifierDepth = null;
      isAfterFinalDecision = false;
      continue;
    }
    if (line.startsWith("'''")) {
      qualifier = cleanWikiText(line);
      oneTreeQualifierDepth = /If the .*case.*given/i.test(qualifier) || /Once you have the case/i.test(qualifier) ? null : -1;
      continue;
    }
    const bullet = /^(\*+)\s*(.+)$/.exec(line);
    if (!bullet) continue;
    const depth = bullet[1]!.length;
    if (oneTreeQualifierDepth !== null && oneTreeQualifierDepth >= 0 && depth <= oneTreeQualifierDepth) {
      qualifier = "";
      oneTreeQualifierDepth = null;
    }
    if (oneTreeQualifierDepth === -1) oneTreeQualifierDepth = depth;
    const optional = /\(\s*'{0,2}Optional'{0,2}\s*\)/i.test(bullet[2]!);
    const text = cleanWikiText(bullet[2]!.replace(/\(\s*'{0,2}Optional'{0,2}\s*\)/gi, ""));
    const conditions = [...sectionConditions(section, isAfterFinalDecision), ...qualifierConditions(qualifier)];
    const stage: Stage = {
      id: objectiveId(text, stages.length),
      name: text,
      sourceTaskId: chapterTaskId,
      sourceObjectiveId: objectiveId(text, stages.length),
      sourceObjectiveKind: "storyObjective",
      optional,
      endingIds: sectionEndings(section, isAfterFinalDecision),
      ...(conditions.length > 0 ? { conditions } : {}),
    };
    const decision = decisionFor(text, section);
    if (decision) stage.decision = decision;
    stages.push(stage);
    if (decision === "ticket_final") isAfterFinalDecision = true;
  }
  return stages;
}

function ticketDecisions(story: StoryDataset): StoryDataset["decisions"] {
  const additions: StoryDataset["decisions"] = [
    {
      id: "ticket_major_evidence",
      chapter: "the-ticket",
      question: "Did you receive the major evidence from They Are Already Here?",
      confidence: "verified",
      options: [
        { id: "received", label: "Received it", effects: { notes: "Deliver the eight major TerraGroup evidence items to Mr. Kerman." } },
        { id: "missed", label: "Missed it", effects: { notes: "Mr. Kerman offers a second-chance objective." } },
      ],
    },
    {
      id: "ticket_prapor_timed",
      chapter: "the-ticket",
      question: "Were Prapor's timed tasks completed?",
      confidence: "verified",
      options: [
        { id: "completed", label: "Completed in time", effects: {} },
        { id: "failed", label: "Failed the timer", effects: { notes: "The Wiki requires handing Secure container Kappa to Prapor." } },
      ],
    },
  ];
  const replaced = new Set(additions.map((decision) => decision.id));
  return [...story.decisions.filter((decision) => !replaced.has(decision.id)), ...additions];
}

export function replaceTicketChapter(story: StoryDataset, wikitext: string): StoryDataset {
  const chapters = story.chapters.map((chapter) => chapter.id === "the-ticket"
    ? { ...chapter, stages: parseStages(wikitext, chapter.sourceTaskId) }
    : chapter);
  return parseStoryDataset({ ...story, chapters, decisions: ticketDecisions(story) });
}
