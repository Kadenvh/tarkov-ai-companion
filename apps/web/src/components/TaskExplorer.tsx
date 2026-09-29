import type { ReactNode } from "react";
import type { TaskGraphDetail, TaskGraphNode } from "../api/types";
import { summarizeTaskGroups, type TaskGroupDimension } from "../lib/taskGraph";
import { Empty } from "./common";

export function TaskInspector({ detail, onSelect }: { detail: TaskGraphDetail | null; onSelect: (id: string) => void }): ReactNode {
  if (!detail) return <aside className="graph-inspector"><Empty>Select a task to inspect its evidence.</Empty></aside>;
  return (
    <aside className="graph-inspector">
      <div className="eyebrow">Task detail</div><h3>{detail.name}</h3>
      <div className="kv"><span className="k">Experience</span><span>{detail.experience.toLocaleString()}</span><span className="k">Requirements</span><span>{detail.requirements.length}</span><span className="k">Direct unlocks</span><span>{detail.unlocks.length}</span></div>
      {detail.wikiLink ? <p><a href={detail.wikiLink} target="_blank" rel="noreferrer">Open EFT Wiki ↗</a></p> : null}
      <h4>Prerequisites</h4>
      {detail.requirements.length === 0 ? <p className="sub">No task prerequisites.</p> : <ul className="graph-detail-list">{detail.requirements.map((requirement) => <li key={`${requirement.taskId}:${requirement.statuses.join(",")}`}><button className="task-detail-link" onClick={() => onSelect(requirement.taskId)}><span className={requirement.satisfied ? "good" : "bad"}>{requirement.satisfied ? "✓" : "○"}</span> {requirement.name}</button><small>{requirement.statuses.join(" / ")}</small></li>)}</ul>}
      {detail.traderRequirements.length > 0 ? <><h4>Trader gates</h4><ul className="graph-detail-list">{detail.traderRequirements.map((gate, index) => <li key={`${gate.trader?.id ?? "unknown"}:${gate.requirementType}:${index}`}><span className={gate.satisfied === true ? "good" : gate.satisfied === false ? "bad" : ""}>{gate.satisfied === true ? "✓" : gate.satisfied === false ? "○" : "?"}</span> {gate.trader?.name ?? "Unknown trader"} {gate.requirementType} {gate.compareMethod} {gate.required ?? "?"}<small>{gate.actual === null ? "Current value not available from progression data" : `Current: ${gate.actual}`}</small></li>)}</ul></> : null}
      <h4>Objectives</h4>
      <ul className="graph-detail-list">{detail.objectives.map((objective) => <li key={objective.id}><span className={objective.progress?.complete ? "good" : ""}>{objective.progress?.complete ? "✓" : "○"}</span> {objective.description}{objective.optional ? " (optional)" : ""}{objective.progress && objective.progress.count > 0 ? <small>{objective.progress.count} recorded</small> : null}{objective.maps.length > 0 ? <small>{objective.maps.join(", ")}</small> : null}</li>)}</ul>
      {detail.unlocks.length > 0 ? <><h4>Directly unlocks</h4><ul className="graph-detail-list">{detail.unlocks.map((task) => <li key={task.id}><button className="task-detail-link" onClick={() => onSelect(task.id)}>{task.name}</button></li>)}</ul></> : null}
      {detail.fails.length > 0 ? <><h4>Branch consequence</h4><ul className="graph-detail-list bad">{detail.fails.map((task) => <li key={task.id}>Completing this fails <button className="task-detail-link" onClick={() => onSelect(task.id)}>{task.name}</button></li>)}</ul></> : null}
      {detail.failedBy.length > 0 ? <><h4>Competing branches</h4><ul className="graph-detail-list bad">{detail.failedBy.map((task) => <li key={task.id}><button className="task-detail-link" onClick={() => onSelect(task.id)}>{task.name}</button> can lock this task</li>)}</ul></> : null}
    </aside>
  );
}

export function TaskList({ tasks, selectedId, onSelect }: { tasks: TaskGraphNode[]; selectedId: string | null; onSelect: (id: string) => void }): ReactNode {
  if (tasks.length === 0) return <Empty>No tasks match these filters.</Empty>;
  return <div className="task-browser-list">{tasks.map((task) => (
    <button key={task.id} className={`task-browser-row ${task.status}${selectedId === task.id ? " selected" : ""}`} onClick={() => onSelect(task.id)}>
      <span className="task-browser-title"><strong>{task.name}</strong><small>{task.trader.name} · L{task.minPlayerLevel}{task.map ? ` · ${task.map.name}` : " · Any location"}</small></span>
      <span className="task-flow-badges">{task.kappaRequired ? <span>Kappa</span> : null}{task.lightkeeperRequired ? <span>LK</span> : null}{task.goalPath ? <span>Goal</span> : null}</span>
      <span className={`graph-status ${task.status}`}>{task.status === "available" ? "requirements met" : task.status === "unverified" ? "trader state needed" : task.status}</span>
      <span className="task-browser-impact"><strong>{task.directUnlocks}</strong><small>direct unlocks</small></span>
    </button>
  ))}</div>;
}

export function TaskGroups({ tasks, dimension, onChoose }: { tasks: TaskGraphNode[]; dimension: TaskGroupDimension; onChoose: (id: string) => void }): ReactNode {
  const groups = summarizeTaskGroups(tasks, dimension);
  if (groups.length === 0) return <Empty>No groups match these filters.</Empty>;
  return <div className="task-group-grid">{groups.map((group) => {
    return <button key={group.id} className="task-group-card" onClick={() => onChoose(group.id)}><div><strong>{group.name}</strong><span>{group.tasks.length} tasks</span></div><div className="task-group-metrics"><span><b>{group.actionable}</b> actionable</span><span><b>{group.completed}</b> complete</span><span><b>{group.impact}</b> unlock impact</span></div></button>;
  })}</div>;
}
