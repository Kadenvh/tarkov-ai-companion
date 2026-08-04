// Repair: remove KORD BREACH seasonal-session rows mis-ingested into the
// main-regular profile before the PvpSeason quarantine fix landed
// (packages/state-engine/src/logs/parse.ts normalizeMode aliased
// `Session mode: PvpSeason` to `regular` until 2026-08-04).
//
// Evidence (docs/research/13-seasonal-identity.md): every row below falls
// inside a log-verified PvpSeason window on the seasonal profile (6a717bd5…);
// the main profile (6101be32…) is untouched by this repair except for one
// falsified timestamp. Full ids stay out of the repo (CONTRACTS §2).
//
//   raids 237 (unknown map), 238 (Interchange), 239 (Customs)  — Aug 4 01:00–02:04
//   raid_plan_snapshot rows for those raids
//   quest_events 473–483                                        — Aug 4 01:03–01:49
//   task_state 5ae449c386f7744bde357697: ts falsified by the seasonal
//     completion (complete flag itself was already correct on main)
//
// Idempotent; writes a timestamped backup next to the DB before touching it.
// Run with the Companion service STOPPED:
//   node scripts/repair/2026-08-04-seasonal-contamination.mjs
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";

const DB = "data/local/profiles/main-regular.sqlite";
const BACKUP = `data/local/profiles/main-regular.pre-seasonal-repair.${new Date().toISOString().slice(0, 10)}.sqlite`;

if (!existsSync(DB)) {
  console.error(`not found: ${DB} — run from the repository root`);
  process.exit(1);
}

const db = new DatabaseSync(DB);

const raids = db
  .prepare("SELECT id, sid, map, started_at FROM raids WHERE id IN (237,238,239)")
  .all();
const quests = db
  .prepare("SELECT id, task_id, status, ts FROM quest_events WHERE id BETWEEN 473 AND 483")
  .all();
if (raids.length === 0 && quests.length === 0) {
  console.log("nothing to repair — already clean");
  process.exit(0);
}

// Safety: refuse if the targeted raid rows are not the expected seasonal ones.
const expectedSids = new Set([
  null,
  "US-SEA03G002_6a71839cacb79cc42c023d38_04.08.26_09-15-56",
  "CA-TOR02G008_6a7186e4acb79cc42c024361_04.08.26_09-29-56",
]);
for (const raid of raids) {
  if (!expectedSids.has(raid.sid)) {
    console.error(`raid ${raid.id} has unexpected sid ${raid.sid} — aborting, nothing changed`);
    process.exit(1);
  }
}

if (!existsSync(BACKUP)) {
  db.exec(`VACUUM INTO '${BACKUP}'`);
  console.log(`backup: ${BACKUP}`);
}

db.exec("BEGIN");
try {
  const snapshots = db.prepare("DELETE FROM raid_plan_snapshot WHERE raid_id IN (237,238,239)").run();
  const raidRows = db.prepare("DELETE FROM raids WHERE id IN (237,238,239)").run();
  const questRows = db.prepare("DELETE FROM quest_events WHERE id BETWEEN 473 AND 483").run();
  const tsFix = db
    .prepare("UPDATE task_state SET ts = NULL WHERE task_id = '5ae449c386f7744bde357697'")
    .run();
  db.exec("COMMIT");
  console.log(
    `removed: ${raidRows.changes} raids, ${snapshots.changes} plan snapshots, ` +
      `${questRows.changes} quest events; cleared ${tsFix.changes} falsified task timestamp`,
  );
} catch (err) {
  db.exec("ROLLBACK");
  throw err;
}

console.log(
  "latest raids now:",
  JSON.stringify(db.prepare("SELECT id, map, started_at FROM raids ORDER BY id DESC LIMIT 3").all()),
);
