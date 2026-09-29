import { useMemo, useState, type ReactNode } from "react";
import { useApp } from "../store";
import { stageVisibility } from "../lib/story";
import { mapDisplayName } from "../lib/maps";
import type { StoryChapter, StoryStage } from "../api/types";
import { Badge } from "./common";

export interface PreparedStoryStep {
  chapter: StoryChapter;
  stage: StoryStage;
}

export function nextStorySteps(
  chapters: StoryChapter[],
  completedChapters: Set<string>,
  progress: Record<string, boolean>,
  decisions: Record<string, string>,
): PreparedStoryStep[] {
  return [...chapters]
    .sort((left, right) => left.order - right.order)
    .filter((chapter) => (chapter.requirements ?? []).every((id) => completedChapters.has(id)))
    .flatMap((chapter) => chapter.stages
      .filter((stage) => !progress[stage.id] && stageVisibility(stage, decisions) !== "hidden")
      .sort((left, right) => Number(left.optional) - Number(right.optional))
      .map((stage) => ({ chapter, stage })));
}

function StepModal({ step, onClose, onComplete }: {
  step: PreparedStoryStep;
  onClose: () => void;
  onComplete: () => void;
}): ReactNode {
  const { chapter, stage } = step;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal story-step-modal" onClick={(event) => event.stopPropagation()}>
        <span className="eyebrow">{chapter.name} · objective detail</span>
        <h3>{stage.name}</h3>
        {chapter.description ? <p>{chapter.description}</p> : null}
        {stage.hint ? <div className="story-intel"><strong>Field note</strong><span>{stage.hint}</span></div> : null}
        <div className="kv">
          <span className="k">Requirement</span><span>{stage.optional ? "Optional" : "Required"}</span>
          <span className="k">Maps</span>
          <span>{stage.maps?.length ? stage.maps.map(mapDisplayName).join(", ") : "No canonical map constraint"}</span>
          {stage.endingId ? <><span className="k">Ending route</span><span>{stage.endingId}</span></> : null}
          {stage.sourceTaskId ? <><span className="k">Source task</span><span className="mono">{stage.sourceTaskId}</span></> : null}
          {stage.sourceObjectiveId ? <><span className="k">Objective</span><span className="mono">{stage.sourceObjectiveId}</span></> : null}
        </div>
        {stage.unlocks?.length ? (
          <div className="story-intel"><strong>Unlocks here</strong><span>{stage.unlocks.map((unlock) => unlock.name).join(" · ")}</span></div>
        ) : null}
        {chapter.notes ? <div className="warning-box">{chapter.notes}</div> : null}
        <div className="row">
          <a className="button" href={chapter.wikiPage} target="_blank" rel="noreferrer">Open Wiki guide ↗</a>
          <button className="primary" onClick={onComplete}>Mark complete</button>
          <button onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

export function StoryPreparation(): ReactNode {
  const { story, storyProgress, storyDecisions, setStageDone } = useApp();
  const [selected, setSelected] = useState<PreparedStoryStep | null>(null);
  const [showAll, setShowAll] = useState(false);
  const completed = useMemo(
    () => new Set(story?.evaluation?.completedChapterIds ?? []),
    [story?.evaluation?.completedChapterIds],
  );
  const steps = useMemo(
    () => nextStorySteps(story?.chapters ?? [], completed, storyProgress, storyDecisions),
    [completed, story, storyDecisions, storyProgress],
  );
  const visibleSteps = showAll ? steps : steps.slice(0, 8);

  if (!story || steps.length === 0) return null;
  return (
    <section className="card story-preparation">
      <div className="preparation-lane-head">
        <div><span className="eyebrow">Storyline intel</span><h3>Upcoming manual steps</h3></div>
        <Badge>{steps.length} actionable</Badge>
      </div>
      <p className="sub">All incomplete steps from unlocked chapters. Open one for its Wiki-backed briefing, canonical IDs, and completion control.</p>
      <div className="story-preparation-grid">
        {visibleSteps.map((step) => (
          <button key={step.stage.id} className="story-preparation-step" onClick={() => setSelected(step)}>
            <span className="eyebrow">{step.chapter.name}</span>
            <strong>{step.stage.name}</strong>
            <span>{step.stage.optional ? "Optional" : "Required"} · open briefing ↗</span>
          </button>
        ))}
      </div>
      {steps.length > 8 ? <button onClick={() => setShowAll((value) => !value)}>{showAll ? "Show next steps only" : `Show all ${steps.length} steps`}</button> : null}
      {selected ? <StepModal
        step={selected}
        onClose={() => setSelected(null)}
        onComplete={() => {
          setStageDone(selected.stage.id, true);
          setSelected(null);
        }}
      /> : null}
    </section>
  );
}
