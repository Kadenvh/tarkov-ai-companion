import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { TaskGraphDetail, TaskGraphNode, TaskGraphResponse } from "../api/types";
import { Empty } from "../components/common";
import { TaskGroups, TaskInspector, TaskList } from "../components/TaskExplorer";
import { TaskGraphCanvas } from "../components/TaskGraphCanvas";
import { dependencyChainIds, sortTaskNodes, type TaskSort } from "../lib/taskGraph";
import { useApp } from "../store";

type GoalScope = "all" | "goal" | "actionable" | "remaining";
type WorkspaceMode = "list" | "traders" | "maps" | "graph";
type TaskFilters = { trader: string; map: string; status: string; minimumImpact: number };

const DEFAULT_FILTERS: TaskFilters = { trader: "all", map: "all", status: "all", minimumImpact: 0 };
const WORKSPACE_MODES: WorkspaceMode[] = ["list", "traders", "maps", "graph"];
const GOAL_SCOPES: GoalScope[] = ["goal", "actionable", "remaining", "all"];

function nodeMatchesScope(node: TaskGraphNode, scope: GoalScope): boolean {
  if (scope === "goal") return node.goalPath;
  if (scope === "actionable") return node.status === "started" || node.status === "available";
  if (scope === "remaining") return node.status !== "completed" && node.status !== "failed";
  return true;
}

function statusLabel(status: string): string {
  if (status === "available") return "requirements met";
  if (status === "unverified") return "trader state needed";
  return status;
}

function nodeMatchesFilters(node: TaskGraphNode, filters: TaskFilters): boolean {
  const matchesMap = filters.map === "all" || (filters.map === "any" ? !node.map : node.map?.id === filters.map);
  return (filters.trader === "all" || node.trader.id === filters.trader) &&
    matchesMap &&
    (filters.status === "all" || node.status === filters.status) &&
    node.directUnlocks >= filters.minimumImpact;
}

function uniqueOptions(nodes: TaskGraphNode[], field: "trader" | "map"): Array<{ id: string; name: string }> {
  const options = nodes.flatMap((node) => node[field] ? [node[field]!] : []);
  return [...new Map(options.map((option) => [option.id, option])).values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function TasksView(): ReactNode {
  const { api, stateRaw, refreshState, pushToast } = useApp();
  const [graph, setGraph] = useState<TaskGraphResponse | null>(null);
  const [detail, setDetail] = useState<TaskGraphDetail | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("graph");
  const [scope, setScope] = useState<GoalScope>("goal");
  const [sort, setSort] = useState<TaskSort>("impact");
  const [descending, setDescending] = useState(true);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [isIsolated, setIsolated] = useState(false);
  const [fitRequest, setFitRequest] = useState(0);
  const [syncing, setSyncing] = useState<"logs" | "progress" | null>(null);

  async function loadGraph(): Promise<void> {
    setGraph(await api.get<TaskGraphResponse>("/api/graph/tasks"));
  }

  useEffect(() => {
    void loadGraph().catch(() => setGraph(null));
  }, [api, stateRaw]);

  useEffect(() => {
    if (!selectedId) return setDetail(null);
    void api.get<TaskGraphDetail>(`/api/graph/tasks/${selectedId}`).then(setDetail).catch(() => setDetail(null));
  }, [api, selectedId]);

  const hasGoalTasks = graph?.nodes.some((node) => node.goalPath) ?? false;

  useEffect(() => {
    if (graph && scope === "goal" && !hasGoalTasks) setScope("actionable");
  }, [graph, hasGoalTasks, scope]);

  const filteredNodes = useMemo(() => {
    if (!graph) return [];
    const text = query.trim().toLowerCase();
    return sortTaskNodes(graph.nodes.filter((node) =>
      nodeMatchesScope(node, scope) && nodeMatchesFilters(node, filters) &&
      (!text || node.name.toLowerCase().includes(text) || node.trader.name.toLowerCase().includes(text)),
    ), sort, descending);
  }, [descending, filters, graph, query, scope, sort]);
  const chainIds = useMemo(() => selectedId && graph ? dependencyChainIds(graph.edges, selectedId) : new Set<string>(), [graph, selectedId]);
  const visibleNodes = useMemo(() => selectedId && isIsolated && graph
    ? sortTaskNodes(graph.nodes.filter((node) => chainIds.has(node.id)), sort, descending)
    : filteredNodes, [chainIds, descending, filteredNodes, graph, isIsolated, selectedId, sort]);
  const traders = useMemo(() => uniqueOptions(graph?.nodes ?? [], "trader"), [graph]);
  const maps = useMemo(() => uniqueOptions(graph?.nodes ?? [], "map"), [graph]);
  const hasFilters = filters.trader !== "all" || filters.map !== "all" || filters.status !== "all" || filters.minimumImpact > 0;

  function changeWorkspace(mode: WorkspaceMode): void {
    setWorkspaceMode(mode);
    if (mode === "traders") setFilters((current) => ({ ...current, trader: "all" }));
    if (mode === "maps") setFilters((current) => ({ ...current, map: "all" }));
    if (mode !== "graph") setIsolated(false);
  }

  function chooseGroup(dimension: "trader" | "map", id: string): void {
    setFilters((current) => ({ ...current, [dimension]: id }));
    setWorkspaceMode("list");
  }

  function isolateTask(taskId: string): void {
    setSelectedId(taskId);
    setIsolated(true);
    setFitRequest((value) => value + 1);
  }

  function clearFocus(): void {
    setSelectedId(null);
    setIsolated(false);
    setFitRequest((value) => value + 1);
  }

  async function syncTasks(source: "logs" | "progress"): Promise<void> {
    setSyncing(source);
    try {
      if (source === "logs") await api.post("/api/sync");
      else await api.post("/api/state/sync/tarkovtracker");
      await refreshState();
      await loadGraph();
      pushToast("info", source === "logs" ? "New EFT log events were reconciled." : "TarkovTracker progression was reconciled.", "Tasks refreshed");
    } catch {
      await loadGraph().catch(() => undefined);
      if (source === "progress") {
        pushToast("warning", "The upstream state was not applied. If it moves progress backward, review the Progress Hold before accepting or rejecting it.", "Progress needs review");
      } else {
        pushToast("warning", "The EFT log sync did not complete. Check Data Sources for the log path and watcher status.", "Log sync failed");
      }
    } finally {
      setSyncing(null);
    }
  }

  if (!graph) return <Empty>Task workspace unavailable for this profile.</Empty>;

  return (
    <div>
      <div className="pagehead"><h2>Tasks</h2><span className="count">{graph.nodes.length} canonical tasks · {graph.edges.length} links{graph.progression.upstreamTasks ? ` · ${graph.progression.upstreamTasks.completed}/${graph.progression.upstreamTasks.total} tracker-relevant` : ""}</span></div>
      <p className="sub">Explore progression by task, trader, map, or dependency chain. TarkovTracker remains the manual correction owner; this workspace adds goal relevance, impact, and canonical evidence.</p>
      <div className="task-source-strip">
        <span className={graph.knowledge.scopeWarning ? "bad" : "good"} title={graph.knowledge.scopeWarning ?? undefined}><b>World</b> {graph.knowledge.snapshotVersion}{graph.knowledge.sessionPlane !== graph.knowledge.worldMode ? ` · ${graph.knowledge.sessionPlane} via ${graph.knowledge.worldMode}` : ""}</span>
        <span className={graph.knowledge.overlay.applied ? "good" : "bad"}><b>Overlay</b> {graph.knowledge.overlay.applied ? `v${graph.knowledge.overlay.version}` : "not validated"}</span>
        <span className={graph.knowledge.wiki?.ready ? "good" : "bad"}><b>Wiki</b> {graph.knowledge.wiki ? `${graph.knowledge.wiki.objectiveCoveragePercent}% objectives · ${graph.knowledge.wiki.blockerCount} conflicts` : "not audited"}</span>
        <span className={graph.progression.pendingRegression ? "bad" : "good"} title={graph.progression.apiUnavailableReason ?? undefined}><b>Progress</b> {graph.progression.pendingRegression ? `${graph.progression.pendingRegression.regressions?.total ?? graph.progression.pendingRegression.differences.total} changes held for review` : !graph.progression.apiAvailable ? "API unavailable" : graph.progression.upstreamTasks ? `${graph.progression.upstreamTasks.completed} / ${graph.progression.upstreamTasks.total} via API` : "not yet reconciled"}</span>
        <button disabled={syncing !== null} onClick={() => void syncTasks("logs")}>{syncing === "logs" ? "Reading logs…" : "Pull EFT logs"}</button>
        <button title={graph.progression.apiUnavailableReason ?? undefined} disabled={syncing !== null || !graph.progression.configured || !graph.progression.apiAvailable} onClick={() => void syncTasks("progress")}>{syncing === "progress" ? "Reading API…" : graph.progression.apiAvailable ? "Refresh API progress" : "API unavailable"}</button>
      </div>
      <div className="task-view-tabs" role="tablist" aria-label="Task views">
        {WORKSPACE_MODES.map((mode) => <button key={mode} role="tab" aria-selected={workspaceMode === mode} className={workspaceMode === mode ? "primary" : ""} onClick={() => changeWorkspace(mode)}>{mode}</button>)}
      </div>
      <div className="graph-toolbar">
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search task or trader…" />
        {GOAL_SCOPES.map((value) => <button key={value} title={value === "goal" && !hasGoalTasks ? "Goal compilation is unavailable for this profile." : undefined} disabled={value === "goal" && !hasGoalTasks} className={scope === value ? "primary" : ""} onClick={() => { setScope(value); setFitRequest((request) => request + 1); }}>{value}</button>)}
      </div>
      <div className="graph-filter-row">
        <select aria-label="Filter by trader" value={filters.trader} onChange={(event) => setFilters({ ...filters, trader: event.target.value })}><option value="all">All traders</option>{traders.map((trader) => <option key={trader.id} value={trader.id}>{trader.name}</option>)}</select>
        <select aria-label="Filter by map" value={filters.map} onChange={(event) => setFilters({ ...filters, map: event.target.value })}><option value="all">All maps</option><option value="any">Any location</option>{maps.map((map) => <option key={map.id} value={map.id}>{map.name}</option>)}</select>
        <select aria-label="Filter by status" value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}><option value="all">All statuses</option>{Object.keys(graph.summary).map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select>
        <select aria-label="Filter by impact" value={filters.minimumImpact} onChange={(event) => setFilters({ ...filters, minimumImpact: Number(event.target.value) })}><option value={0}>Any impact</option><option value={1}>1+ direct unlock</option><option value={3}>3+ direct unlocks</option><option value={5}>5+ direct unlocks</option></select>
        <select aria-label="Sort tasks" value={sort} onChange={(event) => setSort(event.target.value as TaskSort)}><option value="impact">Impact</option><option value="level">Player level</option><option value="name">Name</option></select>
        <button onClick={() => setDescending((value) => !value)}>{descending ? "Descending ↓" : "Ascending ↑"}</button>
        <button disabled={!hasFilters} onClick={() => { setFilters(DEFAULT_FILTERS); setFitRequest((value) => value + 1); }}>Reset filters</button>
        <span className="sub">{visibleNodes.length} shown</span>
      </div>
      {workspaceMode === "graph" && selectedId ? <div className="graph-focus-bar"><span>Dependency chain for <strong>{graph.nodes.find((node) => node.id === selectedId)?.name}</strong> · {chainIds.size} connected tasks</span><div><button className={isIsolated ? "primary" : ""} onClick={() => { setIsolated(!isIsolated); setFitRequest((value) => value + 1); }}>{isIsolated ? "Show context" : "Isolate chain"}</button><button onClick={clearFocus}>Clear focus</button></div></div> : null}
      <div className="graph-legend">
        {Object.entries(graph.summary).map(([status, count]) => <span key={status} className={`graph-status ${status}`}>{statusLabel(status)} {count}</span>)}
        {workspaceMode === "graph" ? <><span className="graph-edge-key requirement">requirement</span><span className="graph-edge-key failure">fails</span></> : null}
      </div>
      {workspaceMode === "graph" ? <div className="task-graph-shell"><TaskGraphCanvas tasks={visibleNodes} edges={graph.edges} selectedId={selectedId} chainIds={chainIds} fitRequest={fitRequest} onSelect={setSelectedId} onIsolate={isolateTask} /><TaskInspector detail={detail} onSelect={setSelectedId} /></div> : null}
      {workspaceMode === "list" ? <div className="task-list-shell"><TaskList tasks={visibleNodes} selectedId={selectedId} onSelect={setSelectedId} /><TaskInspector detail={detail} onSelect={setSelectedId} /></div> : null}
      {workspaceMode === "traders" ? <TaskGroups tasks={visibleNodes} dimension="trader" onChoose={(id) => chooseGroup("trader", id)} /> : null}
      {workspaceMode === "maps" ? <TaskGroups tasks={visibleNodes} dimension="map" onChoose={(id) => chooseGroup("map", id)} /> : null}
    </div>
  );
}
