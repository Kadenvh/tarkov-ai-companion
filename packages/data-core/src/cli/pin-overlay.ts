import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadOverlayManifest, verifyOverlayText } from "../overlay.js";
import { overlayDir } from "../paths.js";

async function run(): Promise<void> {
  const manifest = loadOverlayManifest();
  const response = await fetch(manifest.artifactUrl, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Overlay download failed: ${response.status} ${response.statusText}`);
  const text = await response.text();
  verifyOverlayText(text, manifest);

  mkdirSync(overlayDir(), { recursive: true });
  const target = join(overlayDir(), "overlay.json");
  const staged = `${target}.staged`;
  writeFileSync(staged, text, "utf8");
  renameSync(staged, target);
  console.log(`Pinned tarkov-data-overlay ${manifest.overlayVersion} (${manifest.commit.slice(0, 12)})`);
}

run().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
