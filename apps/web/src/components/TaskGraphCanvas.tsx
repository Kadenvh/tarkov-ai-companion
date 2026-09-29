import { useEffect, useMemo, type ReactNode } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { TaskGraphEdge, TaskGraphNode } from "../api/types";
import { layoutTaskGraph, taskNodeSize } from "../lib/taskGraph";

type TaskNodeData = Record<string, unknown> & TaskGraphNode & { isInChain: boolean; hasSelection: boolean };
type TaskFlowNode = Node<TaskNodeData, "task">;

const STATUS_COLORS: Record<TaskGraphNode["status"], string> = {
  completed: "#57b88a",
  failed: "#e06464",
  started: "#55a7e8",
  available: "#d7a84a",
  unverified: "#a78bca",
  locked: "#e06464",
  blocked: "#68717d",
};

function TaskFlowCard({ data, selected }: NodeProps<TaskFlowNode>): ReactNode {
  const classes = [
    "task-flow-card",
    data.status,
    data.goalPath ? "goal-path" : "",
    data.hasSelection && !data.isInChain ? "dimmed" : "",
    selected ? "selected" : "",
  ].filter(Boolean).join(" ");
  return (
    <div className={classes} title={`${data.name} · ${data.status} (${data.statusSource})`}>
      <Handle type="target" position={Position.Top} />
      <div className="task-flow-badges">
        {data.kappaRequired ? <span>Kappa</span> : null}
        {data.lightkeeperRequired ? <span>LK</span> : null}
        {data.goalPath ? <span>Goal</span> : null}
        <span>Impact {data.directUnlocks}</span>
      </div>
      <strong>{data.name}</strong>
      <small>{data.trader.name} · L{data.minPlayerLevel}{data.map ? ` · ${data.map.name}` : ""}</small>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

function makeNodes(tasks: TaskGraphNode[], edges: TaskGraphEdge[], selectedId: string | null, chainIds: Set<string>): TaskFlowNode[] {
  return layoutTaskGraph(tasks, edges).nodes.map((task) => ({
    id: task.id,
    type: "task",
    position: { x: task.x, y: task.y },
    data: { ...task, isInChain: chainIds.has(task.id), hasSelection: selectedId !== null },
    width: taskNodeSize.width,
    height: taskNodeSize.height,
    selected: task.id === selectedId,
  }));
}

function makeEdges(edges: TaskGraphEdge[], nodeIds: Set<string>): Edge[] {
  return edges.filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to)).map((edge) => ({
    id: `${edge.kind}:${edge.from}:${edge.to}:${edge.statuses.join(",")}`,
    source: edge.from,
    target: edge.to,
    type: "smoothstep",
    className: `task-flow-edge ${edge.kind}`,
    markerEnd: { type: MarkerType.ArrowClosed },
  }));
}

interface CanvasProps {
  tasks: TaskGraphNode[];
  edges: TaskGraphEdge[];
  selectedId: string | null;
  chainIds: Set<string>;
  fitRequest: number;
  onSelect: (taskId: string) => void;
  onIsolate: (taskId: string) => void;
}

function Canvas({ tasks, edges, selectedId, chainIds, fitRequest, onSelect, onIsolate }: CanvasProps): ReactNode {
  const { fitView, setCenter } = useReactFlow();
  const nodes = useMemo(() => makeNodes(tasks, edges, selectedId, chainIds), [chainIds, edges, selectedId, tasks]);
  const flowEdges = useMemo(() => makeEdges(edges, new Set(tasks.map((task) => task.id))), [edges, tasks]);
  const layoutKey = tasks.map((task) => task.id).join("|");

  useEffect(() => {
    const ids = nodes.map((node) => node.id);
    if (ids.length === 0) return;
    requestAnimationFrame(() => void fitView({ nodes: ids.map((id) => ({ id })), padding: 0.18, duration: 350 }));
  }, [fitRequest, fitView, layoutKey]);

  function selectNode(node: TaskFlowNode): void {
    onSelect(node.id);
    void setCenter(node.position.x + taskNodeSize.width / 2, node.position.y + taskNodeSize.height / 2, { zoom: 0.82, duration: 350 });
  }

  return (
    <ReactFlow
      nodes={nodes}
      edges={flowEdges}
      nodeTypes={{ task: TaskFlowCard }}
      nodesDraggable={false}
      nodesConnectable={false}
      minZoom={0.08}
      maxZoom={1.8}
      fitView
      fitViewOptions={{ padding: 0.12 }}
      onNodeClick={(_, node) => selectNode(node as TaskFlowNode)}
      onNodeDoubleClick={(_, node) => onIsolate(node.id)}
      proOptions={{ hideAttribution: false }}
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1} />
      <MiniMap pannable zoomable nodeColor={(node) => STATUS_COLORS[(node.data as TaskNodeData).status]} />
      <Controls showInteractive={false} />
      <div className="task-flow-direction">Tasks flow top → bottom</div>
    </ReactFlow>
  );
}

export function TaskGraphCanvas(props: CanvasProps): ReactNode {
  return <div className="task-flow-canvas"><ReactFlowProvider><Canvas {...props} /></ReactFlowProvider></div>;
}
