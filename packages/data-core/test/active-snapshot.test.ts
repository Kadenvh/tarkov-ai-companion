import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { latestSnapshot } from "../src/snapshot.js";

/**
 * The ACTIVE pin is the M8.2 / CONTRACTS §1.1 hard rule: staged downloads are
 * inert until explicitly promoted. `latestSnapshot()` must follow the pin and
 * only the pin — a missing pin fails hard instead of silently promoting the
 * newest download.
 */
describe("ACTIVE snapshot pin (M8.2)", () => {
  const dirs: string[] = [];

  function snapshotRoot(): string {
    const root = mkdtempSync(join(tmpdir(), "tac-snapshots-"));
    dirs.push(root);
    process.env["TAC_SNAPSHOT_DIR"] = root;
    return root;
  }

  function stage(root: string, version: string): void {
    mkdirSync(join(root, version), { recursive: true });
    writeFileSync(join(root, version, "manifest.json"), JSON.stringify({ version }));
  }

  afterEach(() => {
    delete process.env["TAC_SNAPSHOT_DIR"];
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("resolves the pinned snapshot even when a newer one is staged", () => {
    const root = snapshotRoot();
    stage(root, "1.1.0.0.46624");
    stage(root, "1.2.0.0.50000"); // staged but never activated
    writeFileSync(join(root, "ACTIVE"), "1.1.0.0.46624\n");
    expect(latestSnapshot().version).toBe("1.1.0.0.46624");
  });

  it("uses a mode-scoped pin without changing the default world", () => {
    const root = snapshotRoot();
    stage(root, "1.1.0.0.46624");
    stage(root, "1.1.0.1.46777");
    writeFileSync(join(root, "ACTIVE"), "1.1.0.0.46624\n");
    writeFileSync(join(root, "ACTIVE.pvp-season"), "1.1.0.1.46777\n");

    expect(latestSnapshot("regular").version).toBe("1.1.0.0.46624");
    expect(latestSnapshot("pvp-season").version).toBe("1.1.0.1.46777");
  });

  it("fails hard when no ACTIVE pin exists — staged downloads are never promoted implicitly", () => {
    const root = snapshotRoot();
    stage(root, "1.2.0.0.50000");
    expect(() => latestSnapshot()).toThrow(/No active snapshot pinned/);
  });

  it("fails hard when the pin points at a missing or incomplete snapshot", () => {
    const root = snapshotRoot();
    stage(root, "1.1.0.0.46624");
    writeFileSync(join(root, "ACTIVE"), "9.9.9.9.99999\n");
    expect(() => latestSnapshot()).toThrow(/missing or incomplete/);
  });
});
