import type { ModelClient } from "./model.js";
import type { ServiceClient } from "./service.js";
import type { ToolCallRecord } from "./types.js";
import { BRIEFING_WORD_CAP, truncateAtSentence, wordCount } from "./briefing.js";

type JsonObject = Record<string, unknown>;

export interface CoachSource {
  id: "plan" | "preparation" | "foresight" | "progression" | "ledger";
  endpoint: string;
}

export interface BriefingEvidence {
  kind: "briefing";
  raidIndex: number;
  map: string;
  tasks: { name: string; reasons: string[] }[];
  preparation: { name: string; count: number; route: string; ready: boolean }[];
  warnings: string[];
  economy: { requiredSpendRubles: number; budgetRemainingRubles: number | null; replacementExposureRubles: number };
  progressionObservedAt: string | null;
  planHash: string | null;
  sources: CoachSource[];
}

export interface DebriefEvidence {
  kind: "debrief";
  raid: {
    id: number;
    map: string;
    outcome: string;
    durationSec: number | null;
    endedAt: string | null;
    evidence: JsonObject;
  };
  planned: { hash: string; map: string; tasks: string[] } | null;
  review: {
    raidXp: number | null;
    objectivesAdvanced: string[];
    notes: string | null;
    tags: string[];
  } | null;
  progressionObservedAt: string | null;
  next: { map: string; tasks: string[]; preparation: string[] } | null;
  sources: CoachSource[];
}

export interface CoachResult<T> {
  narrative: string;
  evidence: T;
  sources: CoachSource[];
  generatedBy: "model" | "deterministic";
  modelError?: string;
  truncated: boolean;
  toolCalls: ToolCallRecord[];
}

function object(value: unknown): JsonObject {
  return value && typeof value === "object" ? value as JsonObject : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function string(value: unknown, fallback = "Unknown"): string {
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

function number(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function nullableNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function planEnvelope(raw: unknown): { root: JsonObject; plan: JsonObject } {
  const root = object(raw);
  return { root, plan: object(root["plan"] ?? root) };
}

function mapName(root: JsonObject, key: string): string {
  return string(object(root["mapNames"])[key], key);
}

function warningText(value: unknown): string {
  const warning = object(value);
  if (typeof warning["message"] === "string") return warning["message"];
  const completing = string(object(warning["completing"])["name"], "this choice");
  const failed = array(warning["fails"]).map((entry) => string(object(entry)["name"])).join(", ");
  return failed ? `${completing} conflicts with ${failed}.` : string(warning["consequence"], string(warning["kind"], "Planner warning"));
}

function observedAt(raw: unknown): string | null {
  const value = object(object(raw)["reconciliation"])["observedAt"];
  return typeof value === "string" ? value : null;
}

const BRIEFING_SOURCES: CoachSource[] = [
  { id: "plan", endpoint: "GET /api/plan" },
  { id: "preparation", endpoint: "GET /api/quartermaster" },
  { id: "foresight", endpoint: "GET /api/foresight" },
  { id: "progression", endpoint: "GET /api/state/progression-status" },
];

export async function buildBriefingEvidence(service: ServiceClient, raidIndex: number): Promise<BriefingEvidence> {
  const [planRaw, prepRaw, foresightRaw, progressionRaw] = await Promise.all([
    service.get("/api/plan"),
    service.get(`/api/quartermaster?raids=${raidIndex}`),
    service.get("/api/foresight"),
    service.get("/api/state/progression-status"),
  ]);
  const { root, plan } = planEnvelope(planRaw);
  const raid = object(array(plan["raids"]).find((candidate) => number(object(candidate)["index"]) === raidIndex));
  if (Object.keys(raid).length === 0) throw new Error(`Planned raid ${raidIndex} does not exist.`);
  const prep = object(prepRaw);
  const economy = object(prep["economy"]);
  const raidMap = string(raid["map"]);
  const raidTaskIds = new Set(array(raid["tasks"]).map((entry) => string(object(entry)["id"])).filter((id) => id !== "Unknown"));
  return {
    kind: "briefing",
    raidIndex,
    map: mapName(root, raidMap),
    tasks: array(raid["tasks"]).map((entry) => {
      const task = object(entry);
      return { name: string(task["name"]), reasons: array(task["reasons"]).filter((v): v is string => typeof v === "string") };
    }),
    preparation: array(prep["items"]).filter((entry) => {
      const item = object(entry);
      const route = object(item["route"]);
      const routeRaid = nullableNumber(route["raidIndex"]);
      const taskMatch = array(item["forTasks"]).some((task) => raidTaskIds.has(string(object(task)["id"])));
      return routeRaid === raidIndex || taskMatch;
    }).map((entry) => {
      const item = object(entry);
      const route = object(item["route"]);
      return {
        name: string(item["name"]),
        count: number(item["count"], 1),
        route: `${string(route["kind"], "route")}: ${string(route["detail"], "not specified")}`,
        ready: item["ready"] === true || item["status"] === "ready" || item["status"] === "owned",
      };
    }),
    warnings: array(object(foresightRaw)["warnings"] ?? foresightRaw).map(warningText),
    economy: {
      requiredSpendRubles: number(economy["requiredSpendRubles"], number(prep["totalRubles"])),
      budgetRemainingRubles: nullableNumber(economy["budgetRemainingRubles"]),
      replacementExposureRubles: number(economy["replacementExposureRubles"]),
    },
    progressionObservedAt: observedAt(progressionRaw),
    planHash: typeof root["hash"] === "string" ? root["hash"] : null,
    sources: BRIEFING_SOURCES,
  };
}

export function deterministicBriefing(evidence: BriefingEvidence): string {
  const tasks = evidence.tasks.length
    ? evidence.tasks.map((task) => `${task.name}${task.reasons[0] ? ` — ${task.reasons[0]}` : ""}`).join("; ")
    : "flexible progression";
  const prep = evidence.preparation.length
    ? evidence.preparation.map((item) => `${item.count}× ${item.name} (${item.ready ? "ready" : item.route})`).join(", ")
    : "no task-specific items";
  const warning = evidence.warnings[0] ? ` Warning: ${evidence.warnings[0]} [foresight]` : "";
  return `Raid ${evidence.raidIndex}: ${evidence.map}. Execute ${tasks} [plan]. Prepare ${prep} [preparation].${warning}`;
}

const DEBRIEF_SOURCES: CoachSource[] = [
  { id: "ledger", endpoint: "GET /api/ledger" },
  { id: "plan", endpoint: "GET /api/plan" },
  { id: "preparation", endpoint: "GET /api/quartermaster" },
  { id: "progression", endpoint: "GET /api/state/progression-status" },
];

export async function buildDebriefEvidence(service: ServiceClient, raidId?: number): Promise<DebriefEvidence> {
  const [ledgerRaw, planRaw, prepRaw, progressionRaw] = await Promise.all([
    service.get("/api/ledger?limit=500"),
    service.get("/api/plan"),
    service.get("/api/quartermaster?raids=1"),
    service.get("/api/state/progression-status"),
  ]);
  const observations = array(object(ledgerRaw)["observations"]);
  const selected = object(observations.find((entry) => {
    const raid = object(entry);
    return raidId === undefined ? typeof raid["endedAt"] === "string" : number(raid["id"], -1) === raidId;
  }));
  if (Object.keys(selected).length === 0) throw new Error(raidId === undefined ? "No completed raid is available to debrief." : `Raid ${raidId} does not exist.`);
  const snapshot = object(selected["plan"]);
  const annotation = object(selected["annotation"]);
  const { root, plan } = planEnvelope(planRaw);
  const nextRaid = object(array(plan["raids"])[0]);
  const nextMap = string(nextRaid["map"]);
  const nextTaskIds = new Set(array(nextRaid["tasks"]).map((entry) => string(object(entry)["id"])).filter((id) => id !== "Unknown"));
  const prep = object(prepRaw);
  return {
    kind: "debrief",
    raid: {
      id: number(selected["id"]),
      map: string(selected["map"]),
      outcome: string(selected["outcome"], "unknown"),
      durationSec: nullableNumber(selected["durationSec"]),
      endedAt: typeof selected["endedAt"] === "string" ? selected["endedAt"] : null,
      evidence: object(selected["evidence"]),
    },
    planned: Object.keys(snapshot).length ? {
      hash: string(snapshot["hash"]),
      map: string(snapshot["map"]),
      tasks: array(snapshot["tasks"]).map((entry) => string(object(entry)["name"])),
    } : null,
    review: Object.keys(annotation).length ? {
      raidXp: nullableNumber(annotation["raidXp"]),
      objectivesAdvanced: array(annotation["objectivesAdvanced"]).filter((v): v is string => typeof v === "string"),
      notes: typeof annotation["notes"] === "string" ? annotation["notes"] : null,
      tags: array(annotation["tags"]).filter((v): v is string => typeof v === "string"),
    } : null,
    progressionObservedAt: observedAt(progressionRaw),
    next: Object.keys(nextRaid).length ? {
      map: mapName(root, nextMap),
      tasks: array(nextRaid["tasks"]).map((entry) => string(object(entry)["name"])),
      preparation: array(prep["items"]).filter((entry) => {
        const item = object(entry);
        const routeRaid = nullableNumber(object(item["route"])["raidIndex"]);
        return routeRaid === 1 || array(item["forTasks"]).some((task) => nextTaskIds.has(string(object(task)["id"])));
      }).map((entry) => string(object(entry)["name"])),
    } : null,
    sources: DEBRIEF_SOURCES,
  };
}

export function deterministicDebrief(evidence: DebriefEvidence): string {
  const duration = evidence.raid.durationSec == null ? "unknown duration" : `${Math.round(evidence.raid.durationSec / 60)} minutes`;
  const plan = evidence.planned ? ` Planned: ${evidence.planned.tasks.join(", ") || "flexible raid"}.` : " No plan snapshot was captured.";
  const progress = evidence.review?.objectivesAdvanced.length ? ` Advanced: ${evidence.review.objectivesAdvanced.join(", ")}.` : " No objective advance is confirmed.";
  const next = evidence.next ? ` Next: ${evidence.next.map} — ${evidence.next.tasks.join(", ") || "flexible progression"} [plan].` : "";
  return `Raid ${evidence.raid.id} on ${evidence.raid.map}: ${evidence.raid.outcome}, ${duration} [ledger].${plan}${progress}${next}`;
}

async function narrate<T>(client: ModelClient, evidence: T, fallback: string, wordCap: number): Promise<CoachResult<T>> {
  const prompt = [
    "COACH_EVIDENCE_PACKET",
    "Narrate this evidence in concise plain text. Do not add facts, estimates, advice, or numbers absent from the packet.",
    "Cite factual clauses with the packet source id in square brackets, such as [plan] or [ledger].",
    `Stay under ${wordCap} words.`,
    JSON.stringify(evidence),
  ].join("\n");
  try {
    const result = await client.complete({ system: "You are a grounded Tarkov coach. The supplied evidence packet is the sole authority.", messages: [{ role: "user", content: prompt }], tools: [] });
    const truncated = wordCount(result.text) > wordCap;
    return { narrative: truncated ? truncateAtSentence(result.text, wordCap) : result.text, evidence, sources: (evidence as { sources: CoachSource[] }).sources, generatedBy: "model", truncated, toolCalls: result.toolCalls };
  } catch (error) {
    return { narrative: fallback, evidence, sources: (evidence as { sources: CoachSource[] }).sources, generatedBy: "deterministic", modelError: error instanceof Error ? error.message : String(error), truncated: false, toolCalls: [] };
  }
}

export async function generateGroundedBriefing(client: ModelClient, service: ServiceClient, raidIndex: number): Promise<CoachResult<BriefingEvidence>> {
  const evidence = await buildBriefingEvidence(service, raidIndex);
  return narrate(client, evidence, deterministicBriefing(evidence), BRIEFING_WORD_CAP);
}

export async function generateGroundedDebrief(client: ModelClient, service: ServiceClient, raidId?: number): Promise<CoachResult<DebriefEvidence>> {
  const evidence = await buildDebriefEvidence(service, raidId);
  return narrate(client, evidence, deterministicDebrief(evidence), 240);
}
