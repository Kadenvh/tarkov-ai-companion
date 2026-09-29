import type { TaskGraphEdge, TaskGraphNode } from "../api/types";

export interface PositionedTask extends TaskGraphNode {
  x: number;
  y: number;
}

export interface TaskGraphLayout {
  nodes: PositionedTask[];
  width: number;
  height: number;
}

export type TaskSort = "impact" | "level" | "name";
export type TaskGroupDimension = "trader" | "map";

export interface TaskGroupSummary {
  id: string;
  name: string;
  tasks: TaskGraphNode[];
  actionable: number;
  completed: number;
  impact: number;
}

const NODE_WIDTH = 220;
const NODE_HEIGHT = 68;
const COLUMN_GAP = 28;
const ROW_GAP = 76;

export function nearbyTaskIds(edges: TaskGraphEdge[], taskId: string, hops = 2): Set<string> {
  const nearby = new Set([taskId]);
  let frontier = new Set([taskId]);
  for (let depth = 0; depth < hops; depth++) {
    const next = new Set<string>();
    for (const edge of edges) {
      if (frontier.has(edge.from)) next.add(edge.to);
      if (frontier.has(edge.to)) next.add(edge.from);
    }
    frontier = new Set([...next].filter((id) => !nearby.has(id)));
    for (const id of frontier) nearby.add(id);
  }
  return nearby;
}

function walkTaskEdges(edges: TaskGraphEdge[], taskId: string, reverse: boolean): Set<string> {
  const visited = new Set([taskId]);
  const pending = [taskId];
  while (pending.length > 0) {
    const current = pending.shift()!;
    const nextIds = edges.filter((edge) => (reverse ? edge.to : edge.from) === current)
      .map((edge) => reverse ? edge.from : edge.to);
    for (const next of nextIds) {
      if (visited.has(next)) continue;
      visited.add(next);
      pending.push(next);
    }
  }
  return visited;
}

export function dependencyChainIds(edges: TaskGraphEdge[], taskId: string): Set<string> {
  return new Set([...walkTaskEdges(edges, taskId, true), ...walkTaskEdges(edges, taskId, false)]);
}

export function sortTaskNodes(tasks: TaskGraphNode[], sort: TaskSort, descending: boolean): TaskGraphNode[] {
  const direction = descending ? -1 : 1;
  return [...tasks].sort((left, right) => {
    if (sort === "name") return direction * left.name.localeCompare(right.name);
    const difference = sort === "level"
      ? left.minPlayerLevel - right.minPlayerLevel
      : left.directUnlocks - right.directUnlocks;
    return direction * (difference || left.name.localeCompare(right.name));
  });
}

export function summarizeTaskGroups(tasks: TaskGraphNode[], dimension: TaskGroupDimension): TaskGroupSummary[] {
  const groups = new Map<string, TaskGraphNode[]>();
  for (const task of tasks) {
    const id = task[dimension]?.id ?? "any";
    groups.set(id, [...(groups.get(id) ?? []), task]);
  }
  return [...groups].map(([id, groupTasks]) => ({
    id,
    name: groupTasks[0]?.[dimension]?.name ?? "Any location",
    tasks: groupTasks,
    actionable: groupTasks.filter((task) => task.status === "available" || task.status === "started").length,
    completed: groupTasks.filter((task) => task.status === "completed").length,
    impact: groupTasks.reduce((sum, task) => sum + task.directUnlocks, 0),
  })).sort((left, right) => right.tasks.length - left.tasks.length || left.name.localeCompare(right.name));
}

function taskDepths(nodes: TaskGraphNode[], edges: TaskGraphEdge[]): Map<string, number> {
  const ids = new Set(nodes.map((node) => node.id));
  const requirements = edges.filter((edge) => edge.kind === "requirement" && ids.has(edge.from) && ids.has(edge.to));
  const indegree = new Map(nodes.map((node) => [node.id, 0]));
  const outgoing = new Map<string, string[]>();
  for (const edge of requirements) {
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge.to]);
  }
  const depths = new Map(nodes.map((node) => [node.id, 0]));
  const pending = [...indegree].filter(([, degree]) => degree === 0).map(([id]) => id);
  while (pending.length > 0) {
    const id = pending.shift()!;
    for (const next of outgoing.get(id) ?? []) {
      depths.set(next, Math.max(depths.get(next) ?? 0, (depths.get(id) ?? 0) + 1));
      indegree.set(next, (indegree.get(next) ?? 1) - 1);
      if (indegree.get(next) === 0) pending.push(next);
    }
  }
  return depths;
}

export function layoutTaskGraph(nodes: TaskGraphNode[], edges: TaskGraphEdge[]): TaskGraphLayout {
  const depths = taskDepths(nodes, edges);
  const columns = new Map<number, TaskGraphNode[]>();
  for (const node of nodes) columns.set(depths.get(node.id) ?? 0, [...(columns.get(depths.get(node.id) ?? 0) ?? []), node]);
  const positioned = [...columns].flatMap(([depth, column]) =>
    [...column].sort((left, right) => left.name.localeCompare(right.name)).map((node, row) => ({
      ...node,
      x: 24 + row * (NODE_WIDTH + COLUMN_GAP),
      y: 24 + depth * (NODE_HEIGHT + ROW_GAP),
    })),
  );
  return {
    nodes: positioned,
    width: Math.max(600, ...positioned.map((node) => node.x + NODE_WIDTH + 24)),
    height: Math.max(420, ...positioned.map((node) => node.y + NODE_HEIGHT + 24)),
  };
}

export const taskNodeSize = { width: NODE_WIDTH, height: NODE_HEIGHT };
