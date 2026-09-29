import { useMemo, useState, type ReactNode } from "react";
import type { StoryChapter } from "../api/types";
import { chapterProgress, stageVisibility } from "../lib/story";
import { useApp } from "../store";

const CHAPTER_WIDTH = 210;
const CHAPTER_HEIGHT = 66;
const COLUMN_STEP = 265;

function endingIds(chapter: StoryChapter): string[] {
  return [...new Set(chapter.stages.flatMap((stage) => stage.endingIds ?? []))];
}

export function StoryGraph(): ReactNode {
  const { story, storyProgress, storyDecisions } = useApp();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const chapters = useMemo(() => [...(story?.chapters ?? [])].sort((a, b) => a.order - b.order), [story]);
  const selected = chapters.find((chapter) => chapter.id === selectedId) ?? null;
  if (!story) return null;
  const positions = new Map(chapters.map((chapter, index) => [chapter.id, { x: 24 + index * COLUMN_STEP, y: 55 }]));
  const endingX = 24 + chapters.length * COLUMN_STEP;
  const width = endingX + 230;
  const height = 430;

  return (
    <div className="story-graph-shell">
      <div className="story-graph-scroll">
        <div className="story-graph-canvas" style={{ width, height }}>
          <svg width={width} height={height} aria-hidden="true">
            {chapters.flatMap((chapter) => (chapter.requirements ?? []).flatMap((requiredId) => {
              const from = positions.get(requiredId);
              const to = positions.get(chapter.id);
              return from && to ? <line key={`${requiredId}:${chapter.id}`} className="graph-edge" x1={from.x + CHAPTER_WIDTH} y1={from.y + CHAPTER_HEIGHT / 2} x2={to.x} y2={to.y + CHAPTER_HEIGHT / 2} /> : [];
            }))}
            {chapters.flatMap((chapter) => endingIds(chapter).map((endingId) => {
              const from = positions.get(chapter.id)!;
              const endingIndex = story.endings.findIndex((ending) => ending.id === endingId);
              return <line key={`${chapter.id}:${endingId}`} className="graph-edge ending" x1={from.x + CHAPTER_WIDTH} y1={from.y + CHAPTER_HEIGHT / 2} x2={endingX} y2={190 + endingIndex * 55} />;
            }))}
          </svg>
          {chapters.map((chapter) => {
            const position = positions.get(chapter.id)!;
            const progress = chapterProgress(chapter, storyProgress, storyDecisions);
            return (
              <button key={chapter.id} className={`story-graph-node${progress.complete ? " complete" : ""}${selectedId === chapter.id ? " selected" : ""}`} style={{ left: position.x, top: position.y, width: CHAPTER_WIDTH, height: CHAPTER_HEIGHT }} onClick={() => setSelectedId(chapter.id)}>
                <strong>#{chapter.order} {chapter.name}</strong><span>{progress.done}/{progress.total} required stages</span>
              </button>
            );
          })}
          {story.endings.map((ending, index) => (
            <div key={ending.id} className="story-ending-node" style={{ left: endingX, top: 165 + index * 55 }}><strong>{ending.name}</strong><span>{ending.subtitle}</span></div>
          ))}
        </div>
      </div>
      <aside className="graph-inspector story-inspector">
        {selected ? (
          <>
            <div className="eyebrow">Story chapter</div><h3>{selected.name}</h3>
            <p><a href={selected.wikiPage} target="_blank" rel="noreferrer">Open EFT Wiki ↗</a></p>
            <div className="kv"><span className="k">Canonical quest</span><span className="mono">{selected.sourceTaskId ?? "chapter plane"}</span><span className="k">Stages</span><span>{selected.stages.length}</span></div>
            <h4>Stages and branches</h4>
            <ul className="graph-detail-list">
              {selected.stages.map((stage) => {
                const visibility = stageVisibility(stage, storyDecisions);
                return <li key={stage.id} className={visibility === "hidden" ? "muted" : ""}>{storyProgress[stage.id] ? "✓" : visibility === "conditional" ? "?" : "○"} {stage.name}<small>{[stage.optional ? "optional" : null, ...(stage.endingIds ?? []), visibility === "conditional" ? "decision unresolved" : null].filter(Boolean).join(" · ")}</small></li>;
              })}
            </ul>
          </>
        ) : <p className="sub">Select a chapter to inspect its canonical objectives, branches, and ending assignments.</p>}
      </aside>
    </div>
  );
}
