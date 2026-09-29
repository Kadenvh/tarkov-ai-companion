import { auditStoryAgainstWiki } from "../wiki/story-audit.js";
import { loadWorld } from "../load.js";

try {
  const report = await auditStoryAgainstWiki(loadWorld("regular").story);
  console.log(JSON.stringify(report, null, 2));
  if (!report.ready) process.exitCode = 2;
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
