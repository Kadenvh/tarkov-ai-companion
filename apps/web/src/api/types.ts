/**
 * Local API types for @tac/web — defined from docs/spec/CONTRACTS.md (§3 events,
 * §5 REST/WS, §7 quartermaster) plus the documented service extensions
 * (GET /api/insights/fingerprint, POST /api/state/backfill, GET /api/metrics).
 *
 * The web app builds standalone: it never imports workspace packages. Where the
 * service response shape is not pinned by CONTRACTS (e.g. /api/state dump), the
 * types here are deliberately tolerant and normalized in src/lib/normalize.ts.
 */

// ---------- §5.1 core ----------

export interface HealthResponse {
  ok: boolean;
  version: string;
  snapshotVersion: string;
  profileKey: string;
  /** the active profile's isolated session and world-data plane */
  gameMode: string;
  /** "parked" only when an unrecognized future plane is quarantined */
  planning?: "active" | "parked";
  gameVersion?: string | null;
  patchDetected?: boolean;
  progression?: ProgressionStatus;
}

/** GET /api/profiles + POST /api/profiles/select { profileKey } */
export interface ProfilesResponse {
  profiles: { key: string; label: string; gameMode: string }[];
  activeProfile: string;
}

/** Tolerant /api/state dump — normalized via readPlayerState(). */
export type StateResponse = Record<string, unknown>;

export interface RaidPulseSample {
  id: number;
  score: number;
  elapsedSec: number;
  ts: string;
}

export interface RaidPulseResponse {
  active: boolean;
  samples: RaidPulseSample[];
}

export interface ManualStateBody {
  level?: number;
  faction?: "USEC" | "BEAR";
  prestige?: number;
  hideout?: Record<string, number>;
  traders?: Record<string, { level?: number; rep?: number }>;
  tasks?: Record<string, { complete?: boolean; failed?: boolean }>;
}

/** state-engine BackfillResult (packages/state-engine/src/backfill.ts). */
export interface BackfillResult {
  sessionsScanned: number;
  sessionsReplayed: number;
  sessionsSkipped: number;
  questEventsApplied: number;
  raidsRecorded: number;
  fleaSalesRecorded: number;
  breakpoints?: { profileId: string | null; version: string | null; session: string }[];
}

// ---------- §5.2 planning ----------

export type Goal =
  | { type: "kappa" }
  | { type: "lightkeeper" }
  | { type: "ending"; endingId: "savior" | "survivor" | "fallen" | "debtor" }
  | { type: "prestige"; level: number }
  | { type: "level"; level: number }
  | { type: "tasks"; ids: string[] };

export interface GoalStoryTargetReceipt {
  chapterId: string;
  chapterName: string;
  objectiveId?: string;
  objectiveName?: string;
  maps: string[];
  applicability: "required" | "conditional";
  conditions: Array<{ decision: string; option: string }>;
}

export interface GoalCompilationReceipt {
  ready: boolean;
  blockers: string[];
  tasks: { total: number; completed: number; remaining: number };
  story: { total: number; completed: number; remaining: number; conditional: number };
  nextStoryTargets: GoalStoryTargetReceipt[];
  storyAlternativeGates: Array<{ taskId: string; semantics: "any"; chapterIds: string[] }>;
  prestigeStages: Array<{
    level: number;
    prestigeId: string;
    taskIds: string[];
    storyTargets: Array<{
      chapterId: string;
      objectiveId?: string;
      status: "complete";
      conditions?: Array<{ decision: string; option: string }>;
    }>;
    otherConditions: Record<string, unknown>[];
  }>;
}

export interface PlannerWeights {
  task: number;
  xp: number;
  criticality: number;
  /** weight on trader-rep gains toward unmet Kappa loyalty targets (SPEC #12) */
  loyalty?: number;
}

export interface GoalsResponse {
  goals: Goal[];
  weights?: PlannerWeights;
  isDefault?: boolean;
  catalog?: {
    endings: Array<{ id: Extract<Goal, { type: "ending" }>["endingId"]; name: string; subtitle: string }>;
    prestige: { currentLevel: number; maxLevel: number };
  };
  receipt?: GoalCompilationReceipt;
}

export interface PlannedRaidTask {
  id: string;
  name: string;
  anyMap: boolean;
  reasons: string[];
  value?: {
    total: number;
    effortAdjusted: number;
    components: { completion: number; experience: number; progression: number; loyalty?: number };
    experience: number;
    downstreamGoalTasks: number;
    directUnlocks: { id: string; name: string }[];
    requiredFor: ("goal-path" | "kappa" | "lightkeeper" | "loyalty")[];
  };
  intent?: "complete" | "progress";
  estimatedRaids?: number;
  targets?: {
    id: string;
    description: string;
    current: number;
    target: number;
    estimatedRaids?: number;
    baselineRaids?: number;
    observed?: {
      source: "objective" | "map";
      attempts: number;
      advances: number;
      smoothedHitRate: number;
    };
  }[];
  feasibility?: {
    confidence: "high" | "medium" | "low";
    bottleneck: string | null;
    constraints: string[];
    basis: string;
    calibration?: {
      enabled: boolean;
      applied: boolean;
      samples: number;
      lastObservedAt: string | null;
    };
  };
}

export interface PlanAlternative {
  map: string;
  tasks: { id: string; name: string }[];
  score: number;
  scoreDeltaPct: number;
  estimatedRaids: number;
  expectedRaidsSaved: number;
  reasons: string[];
}

export interface RouteValueReceipt {
  immediate: number;
  followOn: number;
  total: number;
  lookaheadDiscount: number;
  newlyAvailableTasks: { id: string; name: string; map: string | null }[];
  freeTasksUnlocked: { id: string; name: string }[];
}

export interface RouteSummary {
  immediateUtility: number;
  lookaheadUtility: number;
  totalUtility: number;
  mapSequence: string[];
  unlocks: { raidIndex: number; tasks: RouteValueReceipt["newlyAvailableTasks"] }[];
  levelThresholds: {
    taskId: string;
    name: string;
    requiredLevel: number;
    status: "cleared" | "blocked";
    raidIndex: number | null;
  }[];
}

/** Kappa loyalty receipt (SPEC #12) — present when a kappa goal is active. */
export interface LoyaltyProgress {
  perTrader: {
    trader: string;
    name: string;
    reputation: number;
    targetReputation: number;
    requiredPlayerLevel: number;
    met: boolean;
    projectedRaid: number | null;
  }[];
  fence: { name: string; reputation: number; targetReputation: number; met: boolean; guidance: string };
  allMet: boolean;
}

/**
 * planner ExclusivityWarning / story-decision / xp-gate-stall finding. Tolerant:
 * different `kind`s populate different optional fields; the view renders from
 * whatever is present (`message`/`consequence` first).
 */
export interface ForesightWarning {
  kind: string;
  completing?: { id: string; name: string };
  fails?: { id: string; name: string; kappaRequired?: boolean; lightkeeperRequired?: boolean }[];
  severity?: "info" | "warning" | "critical";
  /** free-form consequence text (story decisions) */
  consequence?: string;
  message?: string;
  /** xp-gate stall (kind: "xp-gate") — projected vs required level short-fall. */
  task?: { id: string; name: string };
  requiredLevel?: number;
  projectedLevel?: number;
  levelsShort?: number;
  raidsShort?: number | null;
}

export interface PlannedRaid {
  index: number;
  /** map id, or "any" for a filler-only raid */
  map: string;
  tasks: PlannedRaidTask[];
  levelBefore: number;
  levelAfter: number;
  score: number;
  mapOpportunity?: { compatibleTasks: number; pinnedTasks: number; anyMapTasks: number };
  routeValue?: RouteValueReceipt;
  alternatives?: PlanAlternative[];
  /** foresight warnings attached per raid (CONTRACTS §5.2) */
  warnings?: ForesightWarning[];
}

export interface Plan {
  raids: PlannedRaid[];
  freeTasksCompleted: { id: string; name: string }[];
  goalTaskCount: number;
  remainingGoalTasks: number;
  levelStalls: { taskId: string; name: string; requiredLevel: number }[];
  reachedLevel: number;
  route?: RouteSummary;
  loyaltyProgress?: LoyaltyProgress;
}

export interface PlanResponse extends Plan {
  /** plan hash (CONTRACTS §5.2) */
  hash?: string;
  generatedAt?: string;
  /** map id → display name for every planned raid (CONTRACTS §5.2) */
  mapNames?: Record<string, string>;
  /** alternative attachment point some services use: warnings beside the plan */
  warnings?: ForesightWarning[] | Record<string, ForesightWarning[]>;
  mission?: MissionStatus;
  goalReceipt?: GoalCompilationReceipt;
}

export interface MissionEffortSample {
  attempts: number;
  advances: number;
  lastObservedAt: string;
}

export interface MissionHistoryRow {
  raidId: number;
  map: string;
  outcome: string;
  reviewedAt: string;
  expectedObjectives: number;
  objectivesAdvanced: number;
  hit: boolean;
  objectiveHitRate: number;
}

export interface MissionBottleneck {
  kind: "map" | "task";
  id: string;
  name: string;
  attempts: number;
  advances: number;
  hitRate: number;
  smoothedHitRate: number;
  lowConfidence: boolean;
  lastObservedAt: string;
}

export interface MissionStatus {
  calibrationEnabled: boolean;
  minimumSamples: number;
  evidence: {
    capturedPlanRaids: number;
    reviewedPlannedRaids: number;
    plannedRaids: number;
    reviewCoverage: number;
    planHits: number;
    planHitRate: number | null;
    objectiveOpportunities: number;
    objectiveAdvances: number;
    objectiveHitRate: number | null;
    averageAdvancesPerReviewedRaid: number | null;
    lowConfidence: boolean;
    lastReviewedAt: string | null;
    objectives: Record<string, MissionEffortSample>;
    tasks: Record<string, MissionEffortSample>;
    maps: Record<string, MissionEffortSample>;
    history: MissionHistoryRow[];
    bottlenecks: MissionBottleneck[];
  };
}

export type ForesightResponse = ForesightWarning[] | { warnings: ForesightWarning[] };

// ---------- §7 quartermaster ----------

export interface MapPreparationObjective {
  source: "task" | "storyline";
  taskId: string;
  taskName: string;
  objectiveId: string;
  description: string;
  hint: string | null;
  type: string;
  optional: boolean;
  progress: { count: number; complete: boolean } | null;
  target: number;
  trader: string;
  status: TaskGraphStatus;
  minPlayerLevel: number;
  wikiLink: string | null;
}

export interface MapPreparationResponse {
  scope: { status: "started"; source: "eft-log"; activeTasks: number; activeStorySteps: number; note: string };
  maps: Array<{ name: string; objectives: MapPreparationObjective[] }>;
}

export type RouteKind = "flea" | "trader" | "barter" | "craft" | "find-in-raid";

export interface AcquisitionRoute {
  kind: RouteKind;
  detail: string;
  unitCost?: number;
  totalCost?: number;
  levelGate?: number;
  traderGate?: string;
  craftStation?: string;
  craftMinutes?: number;
  /** find-in-raid: which planned raid (1-based) */
  raidIndex?: number;
}

export interface AcquisitionItem {
  itemId: string;
  name: string;
  count: number;
  fir: boolean;
  reusable: boolean;
  forTasks: { id: string; name: string }[];
  route: AcquisitionRoute;
  alternatives: AcquisitionRoute[];
  reasons: string[];
  ownedCount: number;
  shortage: number;
  remainingCostRubles: number;
  replacementExposureRubles: number;
  ready: boolean;
  status: "ready" | "owned" | "acquire" | "find";
  craftAvailable: boolean;
}

export interface OwnedItemCount {
  total: number;
  fir: number;
}

export interface PreparationState {
  schemaVersion: 1;
  budgetRubles: number | null;
  maxLossRubles: number | null;
  owned: Record<string, OwnedItemCount>;
  ready: string[];
  updatedAt: string | null;
}

export interface AcquisitionPlan {
  raids: number;
  items: AcquisitionItem[];
  totalRubles: number;
  craftSchedule: { itemId: string; station: string; startBy: string; minutes: number }[];
  economy: {
    budgetRubles: number | null;
    requiredSpendRubles: number;
    budgetRemainingRubles: number | null;
    budgetShortfallRubles: number;
    replacementExposureRubles: number;
    maxLossRubles: number | null;
    overLossLimitRubles: number;
    immediateLines: number;
    readyLines: number;
  };
}

// ---------- story (/api/story) ----------

export interface StoryStageCondition {
  decision: string;
  option: string;
}

export interface StoryStage {
  id: string;
  name: string;
  sourceTaskId?: string;
  sourceObjectiveId?: string;
  sourceObjectiveKind?: "storyQuestObjective" | "storyObjective";
  hint?: string;
  maps?: string[];
  optional?: boolean;
  mutuallyExclusiveWith?: string[];
  endingId?: "savior" | "survivor" | "fallen" | "debtor";
  unlocks?: { type: string; id?: string; name: string }[];
  /** present when this stage IS a decision point */
  decision?: string;
  /** present when this stage only exists under a prior decision branch */
  condition?: StoryStageCondition;
  /** all listed decisions must match for this stage to apply */
  conditions?: StoryStageCondition[];
  endingIds?: ("savior" | "survivor" | "fallen" | "debtor")[];
}

export interface StoryChapter {
  id: string;
  name: string;
  sourceTaskId?: string;
  wikiPage: string;
  order: number;
  description?: string;
  notes?: string;
  activation?: string;
  autoStart?: boolean;
  addedIn?: string;
  requirements?: string[];
  questUnlocks?: string[];
  stages: StoryStage[];
}

export interface StoryDecisionOption {
  id: string;
  label: string;
  effects: { locksEndings?: string[]; setsOnlyEnding?: string; notes?: string };
}

export interface StoryDecision {
  id: string;
  chapter: string;
  question: string;
  options: StoryDecisionOption[];
  confidence?: "seed" | "verified";
}

export interface StoryEnding {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  route?: Array<{ label: string; value: string; decision?: string; option?: string; note?: string }>;
}

export interface StoryChapterEvaluation {
  chapterId: string;
  status: "not-started" | "in-progress" | "complete" | "blocked";
  stagesComplete: number;
  stagesTotal: number;
  optionalStagesTotal: number;
  unresolvedDecisions: number;
  wikiRevisionId?: number;
}

export interface StoryEvaluation {
  chapters: StoryChapterEvaluation[];
  completedChapterIds: string[];
  completedObjectiveIds: string[];
  invalidStageIds: string[];
  invalidDecisions: { decisionId: string; optionId: string }[];
  blockers: string[];
}

export interface StoryResponse {
  schemaVersion?: number;
  gameVersion?: string;
  attribution?: string;
  chapters: StoryChapter[];
  decisions: StoryDecision[];
  endings: StoryEnding[];
  /** per-chapter player status when the service provides it (merged with local) */
  playerStatus?: {
    stages?: Record<string, boolean>;
    decisions?: Record<string, string>;
  };
  /** Canonical, Wiki-gated evaluation supplied by the service. */
  evaluation?: StoryEvaluation;
}

// ---------- graph summary ----------

/** Tolerant — normalized via readGraphSummary(). */
export type GraphSummaryResponse = Record<string, unknown>;

export type TaskGraphStatus = "completed" | "failed" | "started" | "available" | "unverified" | "locked" | "blocked";

export interface TaskGraphNode {
  id: string;
  name: string;
  trader: { id: string; name: string };
  map: { id: string; name: string } | null;
  minPlayerLevel: number;
  faction: string;
  status: TaskGraphStatus;
  statusSource: "progress" | "eft-log" | "derived";
  goalPath: boolean;
  kappaRequired: boolean;
  lightkeeperRequired: boolean;
  wikiLink: string | null;
  directUnlocks: number;
}

export interface TaskGraphEdge {
  from: string;
  to: string;
  kind: "requirement" | "failure";
  statuses: string[];
}

export interface TaskGraphResponse {
  nodes: TaskGraphNode[];
  edges: TaskGraphEdge[];
  summary: Record<TaskGraphStatus, number>;
  knowledge: {
    snapshotVersion: string;
    sessionPlane: string;
    worldMode: string;
    scopeWarning: string | null;
    overlay: { applied: boolean; version: string; commit: string; reason: string | null };
    wiki: {
      observedAt: string;
      pages: number;
      tasks: number;
      objectiveCoveragePercent: number;
      blockerCount: number;
      ready: boolean;
    } | null;
  };
  progression: ProgressionStatus & {
    apiAvailable: boolean;
    apiUnavailableReason: string | null;
  };
  lastLogSyncAt: string | null;
}

export interface TaskGraphDetail {
  id: string;
  name: string;
  experience: number;
  availableDelaySeconds: { min: number | null; max: number | null };
  wikiLink: string | null;
  requirements: Array<{ taskId: string; name: string; statuses: string[]; satisfied: boolean }>;
  unlocks: Array<{ id: string; name: string }>;
  fails: Array<{ id: string; name: string }>;
  failedBy: Array<{ id: string; name: string }>;
  objectives: Array<{
    id: string;
    type: string;
    description: string;
    optional: boolean;
    maps: string[];
    progress: { count: number; complete: boolean } | null;
  }>;
  traderRequirements: Array<{
    trader: { id: string; name: string } | null;
    requirementType: string;
    compareMethod: string;
    required: number | null;
    actual: number | null;
    satisfied: boolean | null;
  }>;
}

// ---------- §5.4 environment & insights ----------

export type SettingValue = string | number | boolean;

export interface SettingDiff {
  key: string;
  current?: SettingValue | undefined;
  recommended: SettingValue;
  why: string;
}

/** Tolerant — normalized via readSettingsDiffs() / readAudit(). */
export type EnvironmentSettingsResponse = Record<string, unknown>;

// ---------- Coach Config Audit + sensitivity readout ----------

export type AuditSeverity = "high" | "medium" | "low";

export interface AuditFinding {
  key: string;
  current?: SettingValue | undefined;
  recommended: SettingValue;
  why: string;
  severity: AuditSeverity;
}

export interface AuditConfirmation {
  key: string;
  label: string;
  current: SettingValue;
  why: string;
}

export interface SensitivityReadout {
  hipfire?: number;
  ads?: number;
  optic?: number;
  baseFov?: number;
  ratio?: number;
}

export interface AuditResult {
  findings: AuditFinding[];
  confirmations: AuditConfirmation[];
  sensitivity: SensitivityReadout;
}

export interface ApplyResultResponse {
  backupId?: string | null;
  applied?: SettingDiff[];
  error?: string;
}

export interface NvidiaReportResponse {
  gpu: { name: string; driverVersion: string; vramMiB: number } | null;
  recommendations: {
    surface: "in-game" | "driver";
    setting: string;
    recommended: string;
    why: string;
  }[];
}

export interface PerfMapRow {
  map: string | null;
  n?: number;
  fps_avg?: number | null;
  fps_p1?: number | null;
  frametime_p50?: number | null;
  frametime_p95?: number | null;
  frametime_p99?: number | null;
  /** optional raw frametime samples (ms) — enables the distribution histogram */
  frametimes?: number[];
  regressed?: boolean;
  regression?: { regressed: boolean; reasons: string[] };
}

export type PerfResponse = PerfMapRow[] | { maps?: PerfMapRow[]; rows?: PerfMapRow[] };

export interface RuntimeDiagnosticsResponse {
  service: { pid: number; uptimeSec: number; cpuPct: number; rssMiB: number; heapUsedMiB: number };
  telemetry: { running: boolean; subscribers: number; intervalMs: number; bufferedSamples: number; demandGated: boolean };
  logSync: {
    mode: "on-demand" | "continuous";
    configuredPath: string | null;
    pollIntervalMs: number | null;
    lastSyncAt: string | null;
    lastDurationMs: number | null;
    lastResult: { parsedEvents: number; quests: number; raidsEnded: number; quarantined: number } | null;
  };
  boundaries: { scansRecordingShare: boolean; importsPresentMonOnDemand: boolean };
  experiment: {
    ingestConfigured: boolean;
    transport: "outbound-HERO-to-ZOE-mTLS";
    port: number;
    zoeObserverRunning: boolean;
    zoeObserverLastError: string | null;
    hosts: number;
    batches: number;
    records: number;
    latest: { host_id: string; boot_id: string; seq_end: number; received_utc_ns: string } | null;
  };
}

export type BaselineGate = "UPDATES_IN_PROGRESS" | "UPDATED_VERIFIED" | "DEFERRED_FROZEN";
export type GameFirstMode = "UNKNOWN" | "DORMANT" | "OBSERVE_ONLY" | "MANAGED";

export interface ExperimentSetup {
  baseline_gate: BaselineGate;
  hero: {
    bios_version: string | null;
    nic_driver_version: string | null;
    gamefirst_mode: GameFirstMode;
    gamefirst_profile: string | null;
    gamefirst_policy_hash: string | null;
    gamefirst_router_boost: boolean | null;
    gamefirst_observer_qualified: boolean | null;
  };
  selected_regions: string[];
  zoe_mode: "QUIET" | "COMPANION" | "STREAMING" | "AI_LOAD" | "OTHER";
  notes: string;
  updated_at: string;
}

export interface ExperimentReadinessResponse {
  setup: ExperimentSetup | null;
  baselineReady: boolean;
  blockers: string[];
  storage: { hosts: number; batches: number; records: number; latest: RuntimeDiagnosticsResponse["experiment"]["latest"] };
}

// ---------- telemetry (live observability — GET /api/telemetry/*, WS telemetry.sample) ----------

export interface TelemetrySystem {
  cpuPct: number;
  memUsedMiB: number;
  memTotalMiB: number;
}

/** Optional — omitted when no discrete GPU / no telemetry provider. */
export interface TelemetryGpu {
  utilPct: number;
  memUsedMiB: number;
  memTotalMiB: number;
  coreClockMhz: number;
  tempC: number;
  powerW: number;
}

/** One point of live system/GPU telemetry. `ts` is epoch-ms (normalized). */
export interface TelemetrySample {
  ts: number;
  system: TelemetrySystem;
  gpu?: TelemetryGpu;
}

export interface TelemetryHistory {
  samples: TelemetrySample[];
  intervalMs: number;
}

/** Tolerant — normalized via readTelemetrySample() / readTelemetryHistory(). */
export type TelemetryCurrentResponse = Record<string, unknown>;
export type TelemetryHistoryResponse = Record<string, unknown>;

export interface AmmoEntry {
  id: string;
  name: string;
  shortName: string;
  caliber: string;
  penetration: number;
  damage: number;
  projectileCount: number;
  totalDamage: number;
  fragmentationChance: number;
  initialSpeedMps: number;
  tracer: boolean;
  fleaBanned: boolean;
  tier: "S" | "A" | "B" | "C" | "D" | "E" | "F";
}

export type AmmoResponse = AmmoEntry[] | { table?: AmmoEntry[]; ammo?: AmmoEntry[] };

// insights (@tac/insights output shapes, CONTRACTS §5.4)

export interface SurvivalStat {
  n: number;
  survived: number;
  died: number;
  unknown: number;
  survivalRate: number | null;
  lowConfidence: boolean;
}

export interface SurvivalByMapRow extends SurvivalStat {
  map: string;
}
export interface SurvivalByHourRow extends SurvivalStat {
  hour: number;
}
export interface SurvivalByDurationRow extends SurvivalStat {
  bucket: string;
}

export interface QueueStat {
  n: number;
  avgSec: number | null;
  medianSec: number | null;
  lowConfidence: boolean;
}

export interface RaidSession {
  index: number;
  startTs: string;
  endTs: string;
  startHour: number | null;
  raidCount: number;
  lengthMin: number;
  survived: number;
  died: number;
  unknown: number;
  survivalRate: number | null;
  maps?: string[];
}

export interface SessionRhythm {
  sessions: RaidSession[];
  summary: {
    sessionCount: number;
    totalRaids: number;
    gapMinutes: number;
    raidsPerSession: { mean: number | null; median: number | null };
    sessionLengthMin: { mean: number | null; median: number | null };
    best: { index: number; startTs: string; survivalRate: number } | null;
    worst: { index: number; startTs: string; survivalRate: number } | null;
    n: number;
    lowConfidence: boolean;
  };
}

/** Tolerant — normalized via readInsightsRaids(). */
export type InsightsRaidsResponse = Record<string, unknown>;

export interface IncomePoint {
  period: string;
  total: number;
  count: number;
  cumulative: number;
}

export interface FleaIncome {
  bucket: "daily" | "weekly";
  points: IncomePoint[];
  totalIncome: number;
  n: number;
  lowConfidence: boolean;
  excluded: number;
}

export interface NetWorthEstimate {
  isEstimate: true;
  method: string;
  caveats: string[];
  points: { day: string; fleaCumulative: number; estimatedNetWorth: number }[];
  n: number;
  lowConfidence: boolean;
}

/** Tolerant — normalized via readInsightsEconomy(). */
export type InsightsEconomyResponse = Record<string, unknown>;

// M7.4 net-worth trajectory + goal ETA (GET /api/insights/networth?goal=…)

export interface GoalProjection {
  kind: "rubles" | "level" | "tasks";
  target: number;
  current: number;
  remaining: number;
  reached: boolean;
  pace: { perDay: number | null; perRaid: number | null; windowDays: number; raidsInWindow: number; n: number; source: string };
  etaDays: number | null;
  etaRaids: number | null;
  n: number;
  lowConfidence: boolean;
  note: string;
}

export interface NetWorthGoalReport {
  series: { day: string; fleaCumulative: number; estimatedNetWorth: number }[];
  currentEstimate: number;
  netWorth: NetWorthEstimate;
  goal: GoalProjection | null;
  lowConfidence: boolean;
}

/** Tolerant — normalized via readNetWorthGoal(). */
export type NetWorthGoalResponse = Record<string, unknown>;

// M6.3 config↔outcome attribution (GET /api/insights/attribution)

export interface AttributionFinding {
  metric: "survival" | "fps";
  scope: string;
  changeAt: string;
  connectorId: string;
  capability: string;
  fromHash: string | null;
  toHash: string;
  before: number;
  after: number;
  deltaAbs: number;
  deltaPct: number | null;
  nBefore: number;
  nAfter: number;
  direction: "up" | "down";
  confidence: "ok" | "low";
  label: string;
}

export interface AttributionReport {
  changes: { at: string; connectorId: string; capability: string; fromHash: string | null; toHash: string }[];
  findings: AttributionFinding[];
  counts: { readings: number; withHash: number; raids: number; perfSamples: number };
  lowConfidence: boolean;
  note: string;
}

/** Tolerant — normalized via readAttribution(). */
export type AttributionResponse = Record<string, unknown>;

// M7.5 highlight-index (GET /api/insights/highlights)

export type HighlightMarkerKind =
  | "raid-start"
  | "raid-end"
  | "quest-completed"
  | "quest-failed"
  | "quest-started"
  | "flea-sale"
  | "position";

export interface HighlightMarker {
  tOffsetSec: number;
  kind: HighlightMarkerKind;
  label: string;
  clock: string;
}

export interface RaidHighlights {
  raidId: number;
  sid: string | null;
  map: string | null;
  startedAt: string;
  endedAt: string | null;
  durationSec: number | null;
  outcome: "survived" | "died" | "unknown";
  markers: HighlightMarker[];
}

/** Tolerant — normalized via readHighlights() / readRaidHighlights(). */
export type HighlightsResponse = Record<string, unknown>;

export interface FingerprintResponse {
  features: Record<string, number>;
  explanations: Record<string, string>;
  sampleSizes: { raids: number; decidedRaids: number; questEvents: number; sessions: number };
  lowConfidence: boolean;
}

/** POST /api/sync — one on-demand log pull (two-PC pull model). */
export interface SyncResponse {
  ok: boolean;
  lastSyncAt: string | null;
  logsDir: string | null;
  session: string | null;
  parsedEvents: number;
  quests: number;
  fleaSales: number;
  raidsEnded: number;
  /** events observed on a quarantined session plane (KORD seasonal / unknown mode) and suppressed */
  quarantined?: number;
}

/** GET /api/environment/hardware — detected specs + hardware-dependent perf advice. */
export interface HardwareFacts {
  logicalCores: number;
  physicalCores: number | null;
  totalRamGB: number;
}
export interface PerfSettingAdvice {
  key: "OnlyUsePhysicalCores" | "AutomaticRamCleaner";
  label: string;
  recommend: "on" | "off";
  confidence: "high" | "medium";
  why: string;
}
export interface HardwareResponse {
  hardware: HardwareFacts;
  advice: PerfSettingAdvice[];
}

/** One proposed planner-weight change (agent M4.5). */
export interface WeightChange {
  key: string;
  from: number;
  to: number;
  rationale: string;
}

/** GET /api/agent/propose-weights — a reviewable, never-auto-applied delta. */
export interface ProposeWeightsResponse {
  proposed: PlannerWeights;
  current: PlannerWeights;
  changes: WeightChange[];
  /** true when nothing had enough journal sample to justify a change */
  noChange: boolean;
}

// ---------- §5.6 connectors & §5.7 sources ----------

export type ConnectorHealth = "connected" | "stale" | "missing" | "error";

/** GET /api/connectors row (registry.list + healthAll). */
export interface ConnectorInfo {
  id: string;
  vendor: string;
  capabilities: string[];
  riskTier: string;
  health: ConnectorHealth;
}

/** Read/write budget remaining for a quota-metered source (TarkovTracker). */
export interface SourceQuota {
  readsRemaining?: number;
  writesRemaining?: number;
  resetsAt?: string;
}

/** GET /api/sources/status row (the M10.3 status-view data). */
export interface SourceStatusRow {
  id: string;
  up: boolean;
  apiVersion?: string;
  lastFetch?: string;
  cacheAgeSec?: number;
  quota?: SourceQuota;
  lastError?: string;
}

/** GET /api/sources row (registry.list). */
export interface SourceInfo {
  id: string;
  kind: string;
  baseUrl: string;
  capabilities: string[];
}

/** Tolerant — normalized via readConnectors(). */
export type ConnectorsResponse = ConnectorInfo[] | { connectors?: ConnectorInfo[] };
/** Tolerant — normalized via readSourceStatuses(). */
export type SourceStatusResponse = SourceStatusRow[] | { sources?: SourceStatusRow[] };

export interface ProgressDifference {
  kind: "task" | "objective";
  id: string;
  local: { complete: boolean; failed?: boolean; count?: number };
  upstream: { complete: boolean; failed?: boolean; count?: number };
}

export interface CoachSource {
  id: "plan" | "preparation" | "foresight" | "progression" | "ledger";
  endpoint: string;
}

export interface CoachBriefingResponse {
  briefing: string;
  generatedBy: "model" | "deterministic";
  truncated: boolean;
  modelError?: string;
  sources: CoachSource[];
  evidence: {
    kind: "briefing";
    raidIndex: number;
    map: string;
    tasks: { name: string; reasons: string[] }[];
    preparation: { name: string; count: number; route: string; ready: boolean }[];
    warnings: string[];
    economy: { requiredSpendRubles: number; budgetRemainingRubles: number | null; replacementExposureRubles: number };
    progressionObservedAt: string | null;
    planHash: string | null;
  };
}

export interface CoachDebriefResponse {
  debrief: string;
  generatedBy: "model" | "deterministic";
  truncated: boolean;
  modelError?: string;
  sources: CoachSource[];
  evidence: {
    kind: "debrief";
    raid: { id: number; map: string; outcome: string; durationSec: number | null; endedAt: string | null; evidence: Record<string, unknown> };
    planned: { hash: string; map: string; tasks: string[] } | null;
    review: { raidXp: number | null; objectivesAdvanced: string[]; notes: string | null; tags: string[] } | null;
    progressionObservedAt: string | null;
    next: { map: string; tasks: string[]; preparation: string[] } | null;
  };
}

export interface RaidAnnotation {
  raidXp: number | null;
  notes: string | null;
  tags: string[];
  objectivesAdvanced: string[];
  updatedAt: string;
}

export interface RaidObservation {
  id: number;
  sid: string | null;
  map: string | null;
  mode: string | null;
  queuedAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  queueSec: number | null;
  durationSec: number | null;
  outcome: "survived" | "died" | "unknown";
  source: "live" | "backfill";
  version: string | null;
  schemaVersion: 1;
  evidence: {
    positions: number;
    questEvents: number;
    perfSamples: number;
    connectorReadings: number;
    raidPulses: number;
  };
  annotation: RaidAnnotation | null;
  plan: {
    hash: string;
    capturedAt: string;
    map: string;
    tasks: {
      taskId: string;
      name: string;
      targets: { objectiveId: string; description: string; current: number; target: number }[];
    }[];
  } | null;
}

export interface LedgerCoverage {
  raids: number;
  completedRaids: number;
  incompleteRaids: number;
  recent7d: number;
  decidedOutcomes: number;
  annotated: number;
  reviewBacklog: number;
  withCompleteLifecycle: number;
  withQuestEvidence: number;
  withPositions: number;
  withPerformance: number;
  outcomeCoverage: number;
  annotationCoverage: number;
}

export interface LedgerResponse {
  schemaVersion: 1;
  coverage: LedgerCoverage;
  observations: RaidObservation[];
  tags: string[];
}

export interface ProgressReconciliationView {
  source: "tarkovtracker";
  authority: "upstream";
  writeOwner: "tarkovmonitor";
  observedAt: string;
  fromCache: boolean;
  applied: {
    tasks: number;
    objectives: number;
    hideout: number;
    traders: number;
    level: boolean;
    faction: boolean;
  };
  differences: {
    total: number;
    shown: ProgressDifference[];
    truncated: boolean;
  };
  /** differences that would move progression BACKWARD (quarantined) */
  regressions?: {
    total: number;
    shown: ProgressDifference[];
    truncated: boolean;
  };
}

export interface ProgressionStatus {
  configured: boolean;
  schedulerRunning: boolean;
  syncMinutes: number;
  lastAttemptAt: string | null;
  lastError: string | null;
  reconciliation: ProgressReconciliationView | null;
  /**
   * A backward-moving upstream read held back pending an explicit decision.
   * Apply with POST /api/state/progression/regression/apply, discard with
   * .../reject.
   */
  pendingRegression?: ProgressReconciliationView | null;
  /** restorable pre-apply progression snapshots, newest first */
  snapshots?: { id: number; ts: string; reason: string }[];
  /** Counts reported by the active mode's TarkovTracker projection. */
  upstreamTasks?: { total: number; completed: number } | null;
}

export interface TarkovTrackerSyncResponse {
  ok: boolean;
  changed?: boolean;
  fromCache?: boolean;
  applied?: {
    tasks: number;
    objectives: number;
    level: boolean;
  };
  reconciliation?: NonNullable<ProgressionStatus["reconciliation"]>;
}

// ---------- §3 / §5.3 WS events ----------

export interface WsFrame {
  type: string;
  payload?: unknown;
  ts?: string;
}

export interface RaidEventPayload {
  sid?: string;
  map?: string;
  mode?: string;
  ts?: string;
  durationSec?: number;
  outcome?: "survived" | "died" | "unknown";
}

export interface PositionPayload {
  map?: string | null;
  x: number;
  y: number;
  z: number;
  filename?: string;
  ts: string;
}

export interface QuestChangedPayload {
  taskId: string;
  status: "started" | "completed" | "failed";
  ts: string;
}

export interface NoticePayload {
  message?: string;
  text?: string;
  title?: string;
  level?: "info" | "warning" | "error";
}
