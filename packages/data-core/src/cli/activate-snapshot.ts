import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkInvariants } from "../invariants.js";
import { loadWorld } from "../load.js";
import { snapshotDir } from "../paths.js";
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
for (const mode of ["regular", "pve"] as const) {
  const report = checkInvariants(loadWorld(mode, ref));
  if (!report.ok) {
    console.error(`${mode} invariants failed: ${JSON.stringify(report.broken)}`);
    process.exit(2);
  }
}

writeFileSync(join(snapshotDir(), ACTIVE_SNAPSHOT_FILE), `${version}\n`);
console.log(`Active snapshot: ${version}`);
