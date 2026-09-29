import { gunzipSync } from "node:zlib";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { GameMode } from "@tac/shared";
import { snapshotDir } from "./paths.js";
import type { EndpointName } from "./api.js";

export interface SnapshotRef {
  version: string;
  dir: string;
}

export const ACTIVE_SNAPSHOT_FILE = "ACTIVE";

function activeSnapshotFile(mode?: GameMode): string {
  if (!mode) return ACTIVE_SNAPSHOT_FILE;
  const scoped = `${ACTIVE_SNAPSHOT_FILE}.${mode}`;
  return existsSync(join(snapshotDir(), scoped)) ? scoped : ACTIVE_SNAPSHOT_FILE;
}

/** All snapshot version labels on disk, ascending (lexicographic within a major line). */
export function listSnapshots(): string[] {
  const root = snapshotDir();
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

/**
 * Active snapshot — the explicit `ACTIVE` pin, and only the pin. A missing or
 * empty pin fails hard: downloads stage inertly and never become the running
 * world model without `snapshot:activate` (M8.2 / CONTRACTS §1.1).
 */
export function latestSnapshot(mode?: GameMode): SnapshotRef {
  const activeFile = join(snapshotDir(), activeSnapshotFile(mode));
  const version = existsSync(activeFile) ? readFileSync(activeFile, "utf8").trim() : "";
  if (!version) {
    throw new Error(
      `No active snapshot pinned in ${activeFile} — stage with \`pnpm snapshot\`, then promote with \`pnpm snapshot:activate <version>\``,
    );
  }
  if (!snapshotExists(version)) {
    throw new Error(`Active snapshot ${version} is missing or incomplete in ${snapshotDir()}`);
  }
  return { version, dir: join(snapshotDir(), version) };
}

/** Reference to a specific snapshot version (does not check existence — see {@link snapshotExists}). */
export function snapshotRef(version: string): SnapshotRef {
  return { version, dir: join(snapshotDir(), version) };
}

/** Whether a snapshot for `version` exists on disk (has a manifest.json). */
export function snapshotExists(version: string): boolean {
  return existsSync(join(snapshotDir(), version, "manifest.json"));
}

/** The snapshot immediately preceding `version` on disk, or null if none. */
export function previousSnapshotOf(version: string): string | null {
  const all = listSnapshots();
  const idx = all.indexOf(version);
  if (idx <= 0) return null;
  return all[idx - 1] ?? null;
}

export function loadRaw(ref: SnapshotRef, mode: GameMode, name: string): unknown {
  const file = join(ref.dir, mode, `${name}.json.gz`);
  if (!existsSync(file)) throw new Error(`Missing snapshot file: ${file}`);
  return JSON.parse(gunzipSync(readFileSync(file)).toString("utf8"));
}

/** English string table for a translated endpoint: flat map of key -> localized text. */
export function loadStrings(ref: SnapshotRef, mode: GameMode, name: EndpointName): Record<string, string> {
  return loadRaw(ref, mode, `${name}_en`) as Record<string, string>;
}

/** Resolve a translation key like "<id> name" against a string table, falling back to the key. */
export function tr(strings: Record<string, string>, key: string | null | undefined): string {
  if (!key) return "";
  return strings[key] ?? key;
}
