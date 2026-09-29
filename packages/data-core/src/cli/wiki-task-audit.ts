import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadWorld } from "../load.js";
import { overlayDir } from "../paths.js";
import { latestSnapshot, snapshotRef } from "../snapshot.js";
import { parseKnowledgeAuditMode } from "../knowledge-audit.js";
import { auditTasksAgainstWiki } from "../wiki/task-audit.js";

const args = process.argv.slice(2);
const mode = parseKnowledgeAuditMode(args.filter((arg) => arg.startsWith("--")));
const version = args.find((arg) => !arg.startsWith("--")) ?? latestSnapshot(mode).version;
const world = loadWorld(mode, snapshotRef(version));
const audit = await auditTasksAgainstWiki(world);
const file = join(overlayDir(), `wiki-task-evidence-${version}-${mode}.json`);
writeFileSync(file, `${JSON.stringify(audit, null, 2)}\n`);
console.log(JSON.stringify({ file, ...audit.summary, ready: audit.ready }, null, 2));
if (!audit.ready) process.exitCode = 2;
