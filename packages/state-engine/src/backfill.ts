import { readFileSync } from "node:fs";
import { isGameMode, type GameMode, type SessionMode } from "@tac/shared";
import { listSessionFolders, sessionStreams, type SessionFolder } from "./logs/discover.js";
import { parseLogFileText, type ParsedEvent } from "./logs/parse.js";
import { RaidAssembler, type RaidSignal } from "./logs/raids.js";
import type { ProfileStore } from "./store.js";

/**
 * @tier T1 — historical backfill (SPEC M2.3): replay EVERY session folder,
 * oldest → newest, reconstructing task state, the raid journal, and flea-sale
 * history with `source='backfill'`.
 *
 * Mode windows: a session's events are attributed to the `Session mode:` window
 * they fall in, not to the session as a whole — one game session can switch
 * between the main character and the KORD BREACH Seasonal Character (EFT 1.1).
 * Windows on a quarantined plane (`pvp-season`/`unknown`) are counted in
 * `eventsQuarantined` and never applied.
 *
 * (profileId, version) breakpoints: sessions are attributed to the PMC profile
 * selected in them (`CompleteSelectedProfile`) within the target-mode window;
 * sessions for other profiles (e.g. an alt account) are skipped, and every
 * (profileId, version) change across the scan is reported so callers can
 * reason about patch/prestige boundaries. Scav raids inside a matching session
 * carry a different per-raid profileid — they are still this player's raids
 * and are journaled.
 *
 * Idempotent: all writes dedupe (quest events on (task,status,ts); raids on
 * sid; flea sales on (item,amount,ts)) — re-running changes nothing.
 */

export interface BackfillOptions {
  logsDir: string;
  /** only replay sessions selected into this profile id; default = the profile
   * seen in the most recent session (or the store's persisted profileId) */
  profileId?: string;
  /** only replay windows of this session plane; default = the store's own plane */
  gameMode?: SessionMode;
}

export interface BackfillBreakpoint {
  profileId: string | null;
  version: string | null;
  session: string;
}

export interface BackfillResult {
  sessionsScanned: number;
  sessionsReplayed: number;
  sessionsSkipped: number;
  questEventsApplied: number;
  raidsRecorded: number;
  fleaSalesRecorded: number;
  /** quest/flea/raid events observed in quarantined mode windows and suppressed */
  eventsQuarantined: number;
  breakpoints: BackfillBreakpoint[];
}

interface SessionScan {
  folder: SessionFolder;
  events: ParsedEvent[];
  /** first PMC profile selected in the session (breakpoint attribution) */
  profileId: string | null;
  /** first PMC profile selected per session-mode window */
  profileIdByMode: Partial<Record<SessionMode, string>>;
  /** modes whose windows contained gameplay-relevant activity */
  activeModes: Set<SessionMode>;
}

/** events that make a mode window worth replaying */
const ACTIVITY_KINDS = new Set<ParsedEvent["kind"]>([
  "quest",
  "fleaSale",
  "matchCreated",
  "matchConfirmed",
  "matchFound",
  "gameStarted",
  "matchOver",
]);

function scanSession(folder: SessionFolder): SessionScan {
  const streams = sessionStreams(folder.dir);
  const events: ParsedEvent[] = [];
  for (const file of [...streams.application, ...streams.output, ...streams.pushNotifications]) {
    try {
      events.push(...parseLogFileText(readFileSync(file, "utf8")));
    } catch {
      // unreadable stream (partial copy, locked) — skip the file, keep the session
    }
  }
  events.sort((a, b) => a.ts.localeCompare(b.ts));
  let profileId: string | null = null;
  let mode: SessionMode = "regular";
  const profileIdByMode: Partial<Record<SessionMode, string>> = {};
  const activeModes = new Set<SessionMode>();
  for (const ev of events) {
    if (ev.kind === "sessionMode") mode = ev.mode;
    if (ev.kind === "profile") {
      if (profileId === null) profileId = ev.profileId;
      profileIdByMode[mode] ??= ev.profileId;
    }
    if (ACTIVITY_KINDS.has(ev.kind)) activeModes.add(mode);
  }
  return { folder, events, profileId, profileIdByMode, activeModes };
}

/** Replay all historical sessions into the store. Safe to re-run (idempotent). */
export function backfillHistory(store: ProfileStore, opts: BackfillOptions): BackfillResult {
  const result: BackfillResult = {
    sessionsScanned: 0,
    sessionsReplayed: 0,
    sessionsSkipped: 0,
    questEventsApplied: 0,
    raidsRecorded: 0,
    fleaSalesRecorded: 0,
    eventsQuarantined: 0,
    breakpoints: [],
  };

  const scans = listSessionFolders(opts.logsDir).map(scanSession);
  result.sessionsScanned = scans.length;

  const targetMode = opts.gameMode ?? store.sessionPlane;
  const targetProfile =
    opts.profileId ??
    store.profileId ??
    [...scans].reverse().find((s) => s.profileIdByMode[targetMode] !== undefined)?.profileIdByMode[targetMode] ??
    null;

  let lastKey: string | null = null;
  for (const scan of scans) {
    const key = `${scan.profileId ?? "?"}@${scan.folder.version ?? "?"}`;
    if (key !== lastKey) {
      result.breakpoints.push({
        profileId: scan.profileId,
        version: scan.folder.version,
        session: scan.folder.name,
      });
      lastKey = key;
    }

    const sessionProfile = scan.profileIdByMode[targetMode] ?? null;
    if (
      !scan.activeModes.has(targetMode) ||
      (targetProfile !== null && sessionProfile !== null && sessionProfile !== targetProfile)
    ) {
      result.sessionsSkipped++;
      continue;
    }

    const recordEnded = (signal: RaidSignal): void => {
      if (signal.type !== "ended") return;
      if (signal.draft.mode === targetMode) {
        if (store.recordRaid(signal.draft, "backfill", scan.folder.version) !== null) result.raidsRecorded++;
      } else if (!isGameMode(signal.draft.mode)) {
        result.eventsQuarantined++;
      }
    };

    const assembler = new RaidAssembler("regular");
    let currentMode: SessionMode = "regular";
    for (const ev of scan.events) {
      if (ev.kind === "sessionMode") currentMode = ev.mode;
      switch (ev.kind) {
        case "quest":
          if (currentMode === targetMode) {
            if (store.applyQuestEvent({ taskId: ev.taskId, status: ev.status, ts: ev.ts }, "backfill", false))
              result.questEventsApplied++;
          } else if (!isGameMode(currentMode)) {
            result.eventsQuarantined++;
          }
          break;
        case "fleaSale":
          if (currentMode === targetMode) {
            if (store.recordFleaSale({ itemId: ev.itemId, amount: ev.amount, ts: ev.ts }, false))
              result.fleaSalesRecorded++;
          } else if (!isGameMode(currentMode)) {
            result.eventsQuarantined++;
          }
          break;
        default:
          for (const signal of assembler.next(ev)) recordEnded(signal);
      }
    }
    for (const signal of assembler.flush()) recordEnded(signal);

    if (targetProfile !== null && !store.profileId && sessionProfile === targetProfile)
      store.setMeta("profileId", targetProfile, "backfill");
    result.sessionsReplayed++;
  }

  store.events.emit("state.changed", { reason: "backfill", ts: new Date().toISOString() });
  return result;
}
