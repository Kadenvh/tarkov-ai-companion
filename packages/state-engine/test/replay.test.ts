import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { LogWatcher } from "../src/logs/watcher.js";
import { openProfile } from "../src/store.js";
import { listRaids } from "../src/journal.js";
import type { EngineEventMap } from "../src/events.js";

const FIXTURES = join(import.meta.dirname, "fixtures", "Logs");
const tmpDirs: string[] = [];

/** isolate a subset of session folders so the watcher's "newest" is deterministic */
function logsDirWith(...folders: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "tac-logs-"));
  for (const f of folders) cpSync(join(FIXTURES, f), join(dir, f), { recursive: true });
  tmpDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tmpDirs) rmSync(dir, { recursive: true, force: true });
});

describe("pumpOnce summary (on-demand pull sync)", () => {
  it("reports what it applied and re-syncs are incremental (cursor at EOF)", () => {
    const store = openProfile("pull-summary-regular", { memory: true });
    const watcher = new LogWatcher({
      store,
      logsDir: logsDirWith("log_2026.07.11_4-38-37_1.0.6.0.46010"),
      snapshotVersion: "1.0.6.0.46010",
    });

    const first = watcher.pumpOnce();
    expect(first.session).toContain("1.0.6.0.46010");
    expect(first.parsedEvents).toBeGreaterThan(0);
    expect(first.raidsEnded).toBeGreaterThanOrEqual(1);

    // Cursor now sits at EOF — a second pull ingests nothing new.
    const second = watcher.pumpOnce();
    expect(second.parsedEvents).toBe(0);
    expect(second.raidsEnded).toBe(0);
    expect(second.quests).toBe(0);
  });

  it("returns an empty summary when the logs dir has no sessions", () => {
    const store = openProfile("pull-empty-regular", { memory: true });
    const empty = mkdtempSync(join(tmpdir(), "tac-empty-logs-"));
    tmpDirs.push(empty);
    const summary = new LogWatcher({ store, logsDir: empty }).pumpOnce();
    expect(summary).toEqual({ session: null, parsedEvents: 0, quests: 0, fleaSales: 0, raidsEnded: 0, quarantined: 0 });
  });
});

describe("KORD seasonal quarantine (live watcher)", () => {
  it("suppresses quest/raid/profile ingestion inside a PvpSeason window and applies the regular window", () => {
    const store = openProfile("seasonal-mix-regular", { memory: true });
    const quarantined: EngineEventMap["session.quarantined"][] = [];
    store.events.on("session.quarantined", (p) => quarantined.push(p));
    const watcher = new LogWatcher({
      store,
      logsDir: logsDirWith("log_2026.08.04_0-33-13_1.1.0.0.46624"),
      snapshotVersion: "1.1.0.0.46624",
    });
    const summary = watcher.pumpOnce();

    // regular window still applies: 1 quest started + 1 Customs raid
    expect(summary.quests).toBe(1);
    expect(summary.raidsEnded).toBe(1);
    expect(summary.quarantined).toBeGreaterThan(0);
    expect(quarantined.length).toBe(summary.quarantined);
    expect(quarantined.every((q) => q.mode === "pvp-season")).toBe(true);
    expect(quarantined.map((q) => q.kind)).toContain("quest");
    expect(quarantined.map((q) => q.kind)).toContain("raid");

    const raids = listRaids(store.db);
    expect(raids).toHaveLength(1);
    expect(raids[0]).toMatchObject({ map: "bigmap", mode: "regular" });
    // the seasonal quest completion and the seasonal PMC identity never land
    expect(store.getTask("5ae449c386f7744bde357697")).toBeNull();
    expect(store.getTask("68400926706e0a55e90b0007")).not.toBeNull();
    expect(store.profileId).toBe("0123456789abcdef01234567");
  });

  it("a capture-only seasonal profile ingests ONLY PvpSeason windows (mirror of the regular case)", () => {
    const store = openProfile("seasonal-mix-pvp-season", { memory: true });
    const quarantined: EngineEventMap["session.quarantined"][] = [];
    store.events.on("session.quarantined", (p) => quarantined.push(p));
    const watcher = new LogWatcher({
      store,
      logsDir: logsDirWith("log_2026.08.04_0-33-13_1.1.0.0.46624"),
      snapshotVersion: "1.1.0.0.46624",
    });
    const summary = watcher.pumpOnce();

    // the seasonal Interchange raid IS journaled here; the regular Customs raid is not
    const raids = listRaids(store.db);
    expect(raids).toHaveLength(1);
    expect(raids[0]).toMatchObject({ map: "interchange", mode: "pvp-season" });
    expect(summary.raidsEnded).toBe(1);
    // the seasonal quest completion lands; the regular quest start is quarantined
    expect(store.getTask("5ae449c386f7744bde357697")).not.toBeNull();
    expect(store.getTask("68400926706e0a55e90b0007")).toBeNull();
    // the seasonal PMC becomes THIS profile's identity; regular windows counted out
    expect(store.profileId).toBe("feedbeadfeedbeadfeedbead");
    expect(summary.quarantined).toBeGreaterThan(0);
    expect(quarantined.every((q) => q.mode === "regular")).toBe(true);
  });

  it("restores a quarantined window across a watcher restart (cursor carries the session mode)", () => {
    const dir = mkdtempSync(join(tmpdir(), "tac-seasonal-resume-"));
    tmpDirs.push(dir);
    const folder = join(dir, "log_2026.08.04_2-00-00_1.1.0.0.46624");
    mkdirSync(folder, { recursive: true });
    const app = join(folder, "2026.08.04_2-00-00_1.1.0.0.46624 application_000.log");
    const preRestart =
      "2026-08-04 02:00:05.000|1.1.0.0.46624|Info|application|Session mode: PvpSeason\n" +
      "2026-08-04 02:00:06.000|1.1.0.0.46624|Info|application|driveType:SSD swapDriveType:SSD\n";
    writeFileSync(app, preRestart);

    const store = openProfile("seasonal-resume-regular", { memory: true });
    const first = new LogWatcher({ store, logsDir: dir }).pumpOnce();
    expect(first.parsedEvents).toBe(1); // the mode line was consumed pre-restart

    // seasonal raid arrives only after the "restart" — a fresh watcher instance
    writeFileSync(
      app,
      preRestart +
        "2026-08-04 02:10:00.000|1.1.0.0.46624|Info|application|GameStarted:82.7(11.36) real:92.31(12.02) diff:9.61\n" +
        "2026-08-04 02:25:00.000|1.1.0.0.46624|Info|application|Init: pstrGameVersion: Escape from Tarkov 1.1.0.0.46624\n" +
        "2026-08-04 02:25:01.000|1.1.0.0.46624|Info|application|driveType:SSD swapDriveType:SSD\n",
    );
    const second = new LogWatcher({ store, logsDir: dir }).pumpOnce();
    expect(second.quarantined).toBeGreaterThan(0);
    expect(second.raidsEnded).toBe(0);
    expect(listRaids(store.db)).toHaveLength(0);
  });
});

describe("live watcher replay (M2.2 acceptance: real 2026-05-25 session)", () => {
  it("closes a persisted active raid when EFT has moved to a newer session", () => {
    const store = openProfile("replay-recovery-regular", { memory: true });
    store.events.emit("raid.started", {
      sid: "STALE-SID",
      map: "woods",
      mode: "regular",
      ts: "2026-05-25T11:00:00.000",
    });
    const watcher = new LogWatcher({
      store,
      logsDir: logsDirWith("log_2026.05.25_12-34-11_1.0.5.0.45272"),
    });

    watcher.pumpOnce();

    const recovered = listRaids(store.db).find((raid) => raid.sid === "STALE-SID");
    expect(recovered).toMatchObject({
      map: "woods",
      startedAt: "2026-05-25T11:00:00.000",
      endedAt: "2026-05-25T12:34:11",
    });
  });

  it("tails the output stream and closes a 1.0.6.5 raid at the results-scene unload", () => {
    const root = mkdtempSync(join(tmpdir(), "tac-output-logs-"));
    const name = "log_2026.07.30_9-00-00_1.0.6.5.46221";
    const session = join(root, name);
    mkdirSync(session);
    writeFileSync(
      join(session, "2026.07.30_9-00-00_1.0.6.5.46221 application_000.log"),
      [
        "2026-07-30 09:00:00.000|1.0.6.5.46221|Info|application|TRACE-NetworkGameCreate profileStatus: 'Profileid: test, Status: Busy, Location: Woods, Sid: SID5, shortId: EEEEEE'",
        "2026-07-30 09:01:00.000|1.0.6.5.46221|Info|application|GameStarted:",
        "2026-07-30 09:01:01.000|1.0.6.5.46221|Info|application|next entry",
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(session, "2026.07.30_9-00-00_1.0.6.5.46221 output_000.log"),
      [
        "2026-07-30 09:37:40.137|1.0.6.5.46221|Warn|output|Unloading the last loaded scene Assets/Scenes/UI/SessionEndUIScene.unity(build index: 50), is not supported.",
        "2026-07-30 09:37:41.000|1.0.6.5.46221|Info|output|next entry",
        "",
      ].join("\n"),
    );
    tmpDirs.push(root);

    const store = openProfile("replay-output-regular", { memory: true });
    const summary = new LogWatcher({ store, logsDir: root }).pumpOnce();
    const raids = listRaids(store.db);

    expect(summary.raidsEnded).toBe(1);
    expect(raids).toHaveLength(1);
    expect(raids[0]).toMatchObject({
      map: "woods",
      startedAt: "2026-07-30T09:01:00.000",
      endedAt: "2026-07-30T09:37:40.137",
      durationSec: 2200.1,
    });
  });

  it("detects the Ground Zero raid end-to-end from the real 1.0.5 session logs", () => {
    const store = openProfile("replay-may-regular", { memory: true });
    const emitted: string[] = [];
    const lifecycle: EngineEventMap["raid.ended"][] = [];
    store.events.on("raid.created", () => emitted.push("created"));
    store.events.on("raid.confirmed", (e) => emitted.push(`confirmed:${e.map}`));
    store.events.on("raid.started", (e) => emitted.push(`started:${e.map}`));
    store.events.on("raid.ended", (e) => {
      emitted.push(`ended:${e.map}`);
      lifecycle.push(e);
    });

    const watcher = new LogWatcher({
      store,
      logsDir: logsDirWith("log_2026.05.25_12-34-11_1.0.5.0.45272"),
      snapshotVersion: "1.0.5.0.45272",
    });
    watcher.pumpOnce();

    expect(emitted).toEqual([
      "created",
      "confirmed:sandbox_high",
      "started:sandbox_high",
      "ended:sandbox_high",
    ]);
    expect(lifecycle[0]?.mode).toBe("regular");
    // raid end inferred from the post-raid menu return (this session logged no userMatchOver)
    const raids = listRaids(store.db);
    expect(raids).toHaveLength(1);
    expect(raids[0]).toMatchObject({ map: "sandbox_high", mode: "regular", source: "live", version: "1.0.5.0.45272" });
    expect(raids[0]?.startedAt).toBe("2026-05-25T12:40:07.931");
    expect(raids[0]?.queueSec).toBeGreaterThan(50);
    expect(raids[0]?.durationSec).toBeGreaterThan(500);
  });

  it("replays the real 1.0.6 factory session: 3 raids, quests, profile, no dupes on re-pump", () => {
    const store = openProfile("replay-jul-regular", { memory: true });
    const quests: EngineEventMap["quest.changed"][] = [];
    const profiles: EngineEventMap["profile.detected"][] = [];
    store.events.on("quest.changed", (e) => quests.push(e));
    store.events.on("profile.detected", (e) => profiles.push(e));

    const watcher = new LogWatcher({
      store,
      logsDir: logsDirWith("log_2026.07.11_4-38-37_1.0.6.0.46010"),
      snapshotVersion: "1.0.6.0.46010",
    });
    watcher.pumpOnce();

    const raids = listRaids(store.db);
    expect(raids).toHaveLength(3);
    expect(raids.every((r) => r.map === "factory4_day")).toBe(true);

    // first raid ends with a clean userMatchOver; duration = GameStarted → matchOver
    const clean = raids.find((r) => r.sid?.includes("US-STL01G030"));
    expect(clean?.startedAt).toBe("2026-07-11T05:10:51.990");
    expect(clean?.endedAt).toBe("2026-07-11T05:22:07.133");
    expect(clean?.durationSec).toBeCloseTo(675.1, 0);
    expect(clean?.outcome).toBe("unknown"); // logs carry no survived/died signal

    expect(quests).toEqual([
      { taskId: "68400926706e0a55e90b0007", status: "completed", ts: "2026-07-11T05:04:09.929" },
      { taskId: "68400953506db3b4db0700e7", status: "started", ts: "2026-07-11T05:04:13.069" },
    ]);
    expect(store.getTask("68400926706e0a55e90b0007")).toMatchObject({ complete: true });
    expect(profiles[0]).toMatchObject({ profileId: "0123456789abcdef01234567", mode: "regular" });
    expect(store.profileId).toBe("0123456789abcdef01234567");

    // cursor persisted → a second pump reads nothing new and duplicates nothing
    watcher.pumpOnce();
    expect(listRaids(store.db)).toHaveLength(3);
    expect((store.db.prepare("SELECT COUNT(*) AS n FROM quest_events").get() as { n: number }).n).toBe(2);
    const cursor = store.getLogCursor<{ session: string; offsets: Record<string, number> }>();
    expect(cursor?.session).toBe("log_2026.07.11_4-38-37_1.0.6.0.46010");
    expect(Object.values(cursor?.offsets ?? {}).every((o) => o > 0)).toBe(true);
  });

  it("emits patch.detected once when the log-folder version is ahead of the snapshot (M8.1)", () => {
    const store = openProfile("replay-patch-regular", { memory: true });
    const patches: EngineEventMap["patch.detected"][] = [];
    store.events.on("patch.detected", (e) => patches.push(e));

    const watcher = new LogWatcher({
      store,
      logsDir: logsDirWith("log_2026.05.25_20-57-56_1.0.5.0.45272", "log_2026.07.11_4-38-37_1.0.6.0.46010"),
      snapshotVersion: "1.0.5.0.45272", // pretend the snapshot is one patch behind
    });
    watcher.pumpOnce();
    watcher.pumpOnce();

    expect(patches).toHaveLength(1);
    expect(patches[0]?.version).toBe("1.0.6.0.46010");
  });

  it("switches to a NEW session folder appearing mid-run", () => {
    const store = openProfile("replay-switch-regular", { memory: true });
    const dir = logsDirWith("log_2026.05.25_12-34-11_1.0.5.0.45272");
    const watcher = new LogWatcher({ store, logsDir: dir, snapshotVersion: null });
    watcher.pumpOnce();
    expect(listRaids(store.db)).toHaveLength(1);

    // game restarts → a newer session folder appears
    cpSync(join(FIXTURES, "log_2026.07.11_4-38-37_1.0.6.0.46010"), join(dir, "log_2026.07.11_4-38-37_1.0.6.0.46010"), {
      recursive: true,
    });
    watcher.pumpOnce();
    const raids = listRaids(store.db);
    expect(raids).toHaveLength(4); // 1 (may) + 3 (july)
  });
});
