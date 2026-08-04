import { useEffect, useState, type ReactNode } from "react";
import { useApp } from "../store";
import { mapDisplayName } from "../lib/maps";
import { runthroughStatus } from "../lib/raidClock";
import { findRaidObjectives, formatElapsed } from "../lib/raidView";
import { readRaidOverlayOptions } from "../lib/overlay";

export function RaidOverlay(): ReactNode {
  const { raidBanner, plan } = useApp();
  const [, tick] = useState(0);
  const options = readRaidOverlayOptions(window.location.search);
  const isActive = raidBanner?.kind === "started";

  useEffect(() => {
    document.body.classList.add("overlay-page");
    return () => document.body.classList.remove("overlay-page");
  }, []);

  useEffect(() => {
    if (!isActive) return;
    const timer = window.setInterval(() => tick((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [isActive]);

  if (!isActive || !raidBanner) {
    return options.showIdle ? <div className="raid-overlay idle">Between raids</div> : null;
  }

  const elapsed = Date.now() - raidBanner.at;
  const runthrough = runthroughStatus(elapsed / 1000);
  const objectives = findRaidObjectives(plan?.raids, raidBanner.map)?.tasks ?? [];

  return (
    <main className={`raid-overlay ${options.layout}`}>
      <div className="overlay-top">
        <div>
          <span className="overlay-kicker">Live raid</span>
          <strong>{mapDisplayName(raidBanner.map)}</strong>
        </div>
        <span className="overlay-clock">{formatElapsed(elapsed)}</span>
      </div>
      {options.showRunthrough ? (
        <div className={`overlay-status ${runthrough.met ? "safe" : "risk"}`}>
          {runthrough.met ? "Survival eligible" : `${Math.ceil(runthrough.remainingSec / 60)}m to survival`}
        </div>
      ) : null}
      {options.showObjectives && objectives.length > 0 ? (
        <ol className="overlay-objectives">
          {objectives.slice(0, options.layout === "lower-third" ? 2 : 4).map((task) => (
            <li key={task.id}>{task.name}</li>
          ))}
        </ol>
      ) : null}
    </main>
  );
}
