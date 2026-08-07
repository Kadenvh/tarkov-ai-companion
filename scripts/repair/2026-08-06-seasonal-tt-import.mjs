// Repair: strip a TarkovTracker progression import from a capture-only
// seasonal profile store, leaving log-derived truth intact.
//
// Cause (fixed in the same changeset): `planningParked` gated the scheduled
// read feed but NOT `syncTarkovTracker()` itself, and the UI Sync button calls
// `POST /api/state/sync/tarkovtracker` directly — so pressing Sync while a
// capture-only seasonal profile was active imported the account's regular-PvP
// progression onto the seasonal character (observed 2026-08-07T02:59:57Z:
// 337 tasks, 1001 objectives, 25 hideout modules, level, faction).
//
// Imported rows are cleanly separable from log-derived ones:
//   - task_state: log-derived rows always carry a `ts` (set from the quest
//     event that produced them); imported rows never do.
//   - objective_state / hideout_state: the log stream cannot produce these at
//     all, so every row is imported.
//   - meta: level/faction/displayName/gameEdition/tracker* come only from the
//     import. profileId, gameMode, lastLogCursor and metrics are ours.
// Raids, quest_events and flea_sales are untouched by the import.
//
// Idempotent, transactional, and safe to run while the Companion is open
// (SQLite WAL permits a second writer). Back up first — this deletes rows.
//   node scripts/repair/2026-08-06-seasonal-tt-import.mjs [profileKey]
import { DatabaseSync } from "node:sqlite";
import { copyFileSync, existsSync } from "node:fs";

const KEY = process.argv[2] ?? "main-pvp-season";
const DB = `data/local/profiles/${KEY}.sqlite`;
const BACKUP = `data/local/profiles/${KEY}.pre-tt-import-repair.${new Date().toISOString().slice(0, 10)}.sqlite`;
const IMPORT_META = [
  "level",
  "xpOffset",
  "prestige",
  "faction",
  "displayName",
  "gameEdition",
  "trackerHideoutModules",
  "trackerHideoutParts",
  "lastProgressReconciliation",
  "progressEpoch",
];

if (!existsSync(DB)) {
  console.error(`not found: ${DB} — run from the repository root`);
  process.exit(1);
}

const db = new DatabaseSync(DB);
const count = (sql) => db.prepare(sql).get().n;

const receipt = db.prepare("SELECT value FROM meta WHERE key = 'lastProgressReconciliation'").get();
if (!receipt) {
  console.log(`${KEY}: no progression-import receipt — already clean, nothing to do.`);
  process.exit(0);
}
console.log("contamination receipt:", JSON.parse(receipt.value).applied);
console.log("before:", {
  task_state_imported: count("SELECT COUNT(*) n FROM task_state WHERE ts IS NULL"),
  task_state_from_logs: count("SELECT COUNT(*) n FROM task_state WHERE ts IS NOT NULL"),
  objective_state: count("SELECT COUNT(*) n FROM objective_state"),
  hideout_state: count("SELECT COUNT(*) n FROM hideout_state"),
  raids: count("SELECT COUNT(*) n FROM raids"),
  quest_events: count("SELECT COUNT(*) n FROM quest_events"),
});

if (!existsSync(BACKUP)) {
  copyFileSync(DB, BACKUP);
  console.log(`backup: ${BACKUP}`);
}

db.exec("BEGIN IMMEDIATE");
try {
  const tasks = db.prepare("DELETE FROM task_state WHERE ts IS NULL").run();
  const objectives = db.prepare("DELETE FROM objective_state").run();
  const hideout = db.prepare("DELETE FROM hideout_state").run();
  const traders = db.prepare("DELETE FROM trader_state").run();
  const meta = db
    .prepare(`DELETE FROM meta WHERE key IN (${IMPORT_META.map(() => "?").join(",")})`)
    .run(...IMPORT_META);
  db.exec("COMMIT");
  console.log("removed:", {
    task_state: tasks.changes,
    objective_state: objectives.changes,
    hideout_state: hideout.changes,
    trader_state: traders.changes,
    meta_keys: meta.changes,
  });
} catch (err) {
  db.exec("ROLLBACK");
  throw err;
}

console.log("after:", {
  task_state: count("SELECT COUNT(*) n FROM task_state"),
  completed: count("SELECT COUNT(*) n FROM task_state WHERE complete = 1"),
  raids: count("SELECT COUNT(*) n FROM raids"),
  quest_events: count("SELECT COUNT(*) n FROM quest_events"),
});
console.log(
  "meta kept:",
  db.prepare("SELECT key FROM meta").all().map((r) => r.key).join(", "),
);
console.log("Re-run the backfill on this profile to restore any log-derived state this touched.");
