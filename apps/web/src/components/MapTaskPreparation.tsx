import { useEffect, useState, type ReactNode } from "react";
import { useApp } from "../store";
import type { MapPreparationResponse } from "../api/types";
import { Badge, Empty } from "./common";

export function MapTaskPreparation(): ReactNode {
  const { api, profileKey } = useApp();
  const [data, setData] = useState<MapPreparationResponse | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void api.get<MapPreparationResponse>("/api/preparation/maps")
      .then((next) => { if (active) setData(next); })
      .catch(() => { if (active) setData({ scope: { status: "started", source: "eft-log", activeTasks: 0, activeStorySteps: 0, note: "Active-task data unavailable." }, maps: [] }); });
    return () => { active = false; };
  }, [api, profileKey]);

  return <section className="map-preparation">
    <div className="map-preparation-head">
      <div><span className="eyebrow">Map task board</span><h3>Everything to do in raid, grouped by location</h3></div>
      <span className="sub">{data ? `${data.scope.activeTasks} active tasks · ${data.scope.activeStorySteps} current storyline ${data.scope.activeStorySteps === 1 ? "step" : "steps"}` : "Loading active tasks…"}</span>
    </div>
    {!data ? <Empty>Loading map objectives…</Empty> : <>
      <p className="sub map-preparation-scope">{data.scope.note} Multi-map objectives appear on every relevant map.</p>
      {data.maps.map((map) => {
      const expanded = open === map.name;
      const tasks = map.objectives.filter((objective) => objective.source === "task");
      const storyline = map.objectives.filter((objective) => objective.source === "storyline");
      return <div className="map-objective-group" key={map.name}>
        <button className="map-objective-head" onClick={() => setOpen(expanded ? null : map.name)}>
          <strong>{map.name === "The Lab" ? "Labs" : map.name}</strong>
          <span>{tasks.length} tasks{storyline.length ? ` · ${storyline.length} story` : ""}</span><span>{expanded ? "▾" : "▸"}</span>
        </button>
        {expanded ? <div className="map-objective-list">
          {map.objectives.length === 0 ? <Empty>No incomplete mapped objectives.</Empty> : <>
            {storyline.length ? <ObjectiveGroup label="Current storyline" objectives={storyline} mapName={map.name} /> : null}
            {tasks.length ? <ObjectiveGroup label="Active trader tasks" objectives={tasks} mapName={map.name} /> : null}
          </>}
        </div> : null}
      </div>;
      })}
    </>}
  </section>;
}

function ObjectiveGroup({ label, objectives, mapName }: {
  label: string;
  objectives: MapPreparationResponse["maps"][number]["objectives"];
  mapName: string;
}): ReactNode {
  return <section className="map-objective-section">
    <span className="eyebrow map-objective-section-label">{label}</span>
    {objectives.map((objective) => <article
      className={`map-objective${objective.source === "storyline" ? " map-objective-storyline" : ""}`}
      key={`${mapName}:${objective.objectiveId}`}
    >
      <div>
        <strong>{objective.description}</strong>
        <span className="sub">{objective.source === "storyline" ? `${objective.taskName} storyline` : `${objective.taskName} · ${objective.trader} · player level ${objective.minPlayerLevel}`}</span>
        {objective.hint ? <span className="sub map-objective-hint">{objective.hint}</span> : null}
      </div>
      <div className="map-objective-badges">
        <Badge>{objective.source === "storyline" ? "STORYLINE" : objective.status.toUpperCase()}</Badge>
        {objective.target > 1 || objective.progress?.count ? <Badge>{objective.progress?.count ?? 0} / {objective.target}</Badge> : null}
        {objective.optional ? <Badge>OPTIONAL</Badge> : null}
      </div>
      {objective.wikiLink ? <a href={objective.wikiLink} target="_blank" rel="noreferrer">Wiki guide ↗</a> : null}
    </article>)}
  </section>;
}
