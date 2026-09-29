import { writeFileSync } from "node:fs";
import { EOL } from "node:os";
import { join } from "node:path";
import { checkInvariants } from "../invariants.js";
import { loadWorld } from "../load.js";
import { snapshotDir } from "../paths.js";
import { GameMode } from "@tac/shared";
import {
  ACTIVE_SNAPSHOT_FILE,
  snapshotExists,
  snapshotRef,
} from "../snapshot.js";

const version = process.argv[2];
if (!version || !snapshotExists(version)) {
  console.error(`Snapshot ${version ?? "(missing)"} is not available.`);
  process.exit(1);
}

const ref = snapshotRef(version);
const modeIndex = process.argv.indexOf("--mode");
const selectedMode = modeIndex === -1 ? null : GameMode.parse(process.argv[modeIndex + 1]);
const modes = selectedMode ? [selectedMode] : GameMode.options;
for (const mode of modes) {
  const world = loadWorld(mode, ref);
  if (!world.overlay.applied) {
    console.error(`${mode} knowledge overlay is not pinned for snapshot ${version}: ${world.overlay.reason}`);
    process.exit(3);
  }
  const report = checkInvariants(world);
  if (!report.ok) {
    console.error(`${mode} invariants failed: ${JSON.stringify(report.broken)}`);
    process.exit(2);
  }
  console.log(`${mode}: ${report.taskCount} tasks, ${report.kappaCount} Kappa, ${report.lightkeeperCount} Lightkeeper`);
}

const activeFile = selectedMode ? `${ACTIVE_SNAPSHOT_FILE}.${selectedMode}` : ACTIVE_SNAPSHOT_FILE;
writeFileSync(join(snapshotDir(), activeFile), `${version}${EOL}`);
console.log(`Active snapshot${selectedMode ? ` (${selectedMode})` : ""}: ${version}`);
